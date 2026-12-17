import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { normalizeEmail } from '#common/database/query.utils.js';
import type { AuthenticatedUser } from '#common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '#common/interfaces/request-meta.interface.js';
import { sha256 } from '#common/security/crypto.util.js';
import { PasswordHasher } from '#common/security/password-hasher.service.js';
import type { AppConfig } from '#config/configuration.js';
import { AccessControlService } from '#modules/access-control/access-control.service.js';
import type { UserAccess } from '#modules/access-control/effective-access.js';
import { AuditAction } from '#modules/audit/audit-action.enum.js';
import { AuditService } from '#modules/audit/audit.service.js';
import type { UpdateProfileDto } from '#modules/users/dto/update-profile.dto.js';
import type { User } from '#modules/users/entities/user.entity.js';
import { UsersService } from '#modules/users/users.service.js';
import { AuthErrors } from './auth.errors.js';
import { AuthEvents, PasswordResetRequestedEvent } from './auth.events.js';
import type { ChangePasswordDto } from './dto/change-password.dto.js';
import type { LoginDto } from './dto/login.dto.js';
import type { ResetPasswordDto } from './dto/reset-password.dto.js';
import type { IssuedTokens } from './interfaces/token-payload.interface.js';
import { MfaChallengeService } from './mfa/mfa-challenge.service.js';
import { type MfaMethod, MfaService } from './mfa/mfa.service.js';
import { LoginAttemptService } from './services/login-attempt.service.js';
import {
  PASSWORD_RESET_TTL_SECONDS,
  PasswordResetService,
} from './services/password-reset.service.js';
import { type SessionInfo, SessionService } from './services/session.service.js';
import { TokenService } from './services/token.service.js';

export interface AuthResult {
  user: User;
  access: UserAccess;
  tokens: IssuedTokens;
}

/** Password accepted, but the account uses two-factor authentication: a code is needed. */
export interface MfaRequiredResult {
  mfaRequired: true;
  /** Goes into an HttpOnly cookie, never into the response body. */
  challengeToken: string;
  expiresInSeconds: number;
}

export type LoginResult = AuthResult | MfaRequiredResult;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly accessTtlSeconds: number;

  constructor(
    private readonly usersService: UsersService,
    private readonly passwordHasher: PasswordHasher,
    private readonly tokenService: TokenService,
    private readonly sessionService: SessionService,
    private readonly loginAttempts: LoginAttemptService,
    private readonly passwordReset: PasswordResetService,
    private readonly mfa: MfaService,
    private readonly mfaChallenges: MfaChallengeService,
    private readonly accessControl: AccessControlService,
    private readonly audit: AuditService,
    private readonly events: EventEmitter2,
    config: ConfigService<AppConfig, true>,
  ) {
    this.accessTtlSeconds = config.get('auth.accessTtlSeconds', { infer: true });
  }

  // ---------- Sign in / out ----------

  async login(dto: LoginDto, meta: RequestMeta): Promise<LoginResult> {
    const email = normalizeEmail(dto.email);

    // Counted before anything else (atomic), so parallel requests cannot exceed the limit.
    const attempt = await this.loginAttempts.registerAttempt(email);
    if (!attempt.allowed) {
      await this.audit.record({
        action: AuditAction.AUTH_LOGIN_LOCKED,
        meta,
        metadata: { emailHash: sha256(email) },
      });
      throw AuthErrors.accountLocked(attempt.retryAfterSeconds);
    }

    const user = await this.usersService.findByEmailWithPassword(email);
    if (!user) {
      // Spend the same time as a real verification so attackers cannot tell
      // "unknown e-mail" from "wrong password" by measuring response time.
      await this.passwordHasher.verifyDummy(dto.password);
      return this.rejectLogin(email, null, 'unknown_email', meta);
    }
    // Read BEFORE checking the password: see the epoch check after the session is created.
    const epoch = await this.sessionService.getEpoch(user.id);
    if (!(await this.passwordHasher.verify(user.passwordHash, dto.password))) {
      return this.rejectLogin(email, user.id, 'invalid_password', meta);
    }
    if (!user.isActive) {
      await this.audit.record({
        action: AuditAction.AUTH_LOGIN_FAILED,
        actorId: user.id,
        meta,
        metadata: { reason: 'inactive' },
      });
      throw AuthErrors.accountInactive();
    }

    if (this.passwordHasher.needsRehash(user.passwordHash)) {
      await this.usersService.updatePasswordHash(
        user.id,
        await this.passwordHasher.hash(dto.password),
      );
    }

    if (user.mfaEnabledAt) {
      // Second factor needed. The attempt counter is NOT reset yet: password and code
      // guesses share the per-account lockout budget.
      const challenge = await this.mfaChallenges.create({ userId: user.id, email, epoch });
      return {
        mfaRequired: true,
        challengeToken: challenge.token,
        expiresInSeconds: challenge.expiresInSeconds,
      };
    }
    return this.completeLogin(user, email, epoch, meta, { method: 'password' });
  }

  /** Second sign-in step: the code from the authenticator app, or a recovery code. */
  async verifyMfaLogin(
    challengeToken: string | undefined,
    code: string,
    meta: RequestMeta,
  ): Promise<AuthResult> {
    const challenge = await this.mfaChallenges.find(challengeToken);
    if (!challenge || !challengeToken) {
      throw AuthErrors.mfaChallengeExpired();
    }

    const attempt = await this.loginAttempts.registerAttempt(challenge.email);
    if (!attempt.allowed) {
      await this.mfaChallenges.discard(challengeToken);
      await this.audit.record({
        action: AuditAction.AUTH_LOGIN_LOCKED,
        actorId: challenge.userId,
        meta,
        metadata: { step: 'mfa' },
      });
      throw AuthErrors.accountLocked(attempt.retryAfterSeconds);
    }

    const user = await this.usersService.findById(challenge.userId);
    if (!user?.isActive || !user.mfaEnabledAt) {
      await this.mfaChallenges.discard(challengeToken);
      throw AuthErrors.mfaChallengeExpired();
    }

    const method = await this.mfa.verifyCode(user.id, code);
    if (!method) {
      await this.mfaChallenges.registerFailure(challengeToken);
      await this.audit.record({ action: AuditAction.AUTH_MFA_FAILED, actorId: user.id, meta });
      throw AuthErrors.mfaInvalidCode();
    }
    // Two parallel requests with valid codes: only the one that deletes the challenge wins.
    if (!(await this.mfaChallenges.consume(challengeToken))) {
      throw AuthErrors.mfaChallengeExpired();
    }
    if (method === 'recovery-code') {
      await this.audit.record({
        action: AuditAction.AUTH_MFA_RECOVERY_CODE_USED,
        actorId: user.id,
        meta,
      });
    }
    return this.completeLogin(user, challenge.email, challenge.epoch, meta, {
      method: 'password',
      mfa: method,
    });
  }

  /**
   * After enabling two-factor authentication: every existing session (created without the
   * second factor) is revoked and the current device gets a fresh session.
   */
  async restartSessionsAfterMfaEnabled(
    actor: AuthenticatedUser,
    meta: RequestMeta,
  ): Promise<AuthResult> {
    await this.sessionService.revokeAllForUser(actor.id);
    const user = await this.usersService.findById(actor.id);
    if (!user?.isActive) {
      throw AuthErrors.sessionExpired();
    }
    const session = await this.sessionService.create(user.id, meta);
    const tokens = await this.issueTokens(
      user,
      session.sessionId,
      session.refreshJti,
      session.expiresInSeconds,
    );
    return { user, access: await this.accessControl.getUserAccess(user.id), tokens };
  }

  /**
   * Refresh token rotation with reuse detection:
   * every refresh issues a NEW refresh token and invalidates the old one. If an old
   * (already used) token shows up again, it was probably stolen -> all sessions of the
   * user are revoked.
   */
  async refresh(refreshToken: string | undefined, meta: RequestMeta): Promise<AuthResult> {
    const payload = refreshToken ? await this.tokenService.verifyRefreshToken(refreshToken) : null;
    if (!payload) {
      throw AuthErrors.sessionExpired();
    }

    const newJti = randomUUID();
    const rotation = await this.sessionService.rotate(payload.sid, payload.jti, newJti);
    if (rotation.status === 'missing') {
      throw AuthErrors.sessionExpired();
    }
    if (rotation.status === 'reused') {
      await this.sessionService.revokeAllForUser(payload.sub);
      await this.audit.record({
        action: AuditAction.AUTH_REFRESH_TOKEN_REUSED,
        actorId: payload.sub,
        meta,
        metadata: { sessionId: payload.sid },
      });
      throw AuthErrors.sessionExpired();
    }

    const user = await this.usersService.findById(payload.sub);
    if (!user?.isActive) {
      await this.sessionService.revoke(payload.sid, payload.sub);
      throw AuthErrors.sessionExpired();
    }

    const tokens = await this.issueTokens(user, payload.sid, newJti, rotation.remainingSeconds);
    return { user, access: await this.accessControl.getUserAccess(user.id), tokens };
  }

  /** Revokes the session identified by the refresh token (works even if the access token expired). */
  async logout(refreshToken: string | undefined, meta: RequestMeta): Promise<void> {
    const payload = refreshToken ? await this.tokenService.verifyRefreshToken(refreshToken) : null;
    if (!payload) {
      return;
    }
    await this.sessionService.revoke(payload.sid, payload.sub);
    await this.audit.record({ action: AuditAction.AUTH_LOGOUT, actorId: payload.sub, meta });
  }

  /** Signs the user out on every device (e.g. after losing a laptop). */
  async logoutAll(actor: AuthenticatedUser, meta: RequestMeta): Promise<void> {
    await this.sessionService.revokeAllForUser(actor.id);
    await this.audit.record({ action: AuditAction.AUTH_LOGOUT_ALL, actorId: actor.id, meta });
  }

  // ---------- Own account ----------

  async getProfile(actor: AuthenticatedUser): Promise<User> {
    return this.usersService.getById(actor.id);
  }

  updateProfile(actor: AuthenticatedUser, dto: UpdateProfileDto, meta: RequestMeta): Promise<User> {
    return this.usersService.updateProfile(actor.id, dto, meta);
  }

  listSessions(actor: AuthenticatedUser): Promise<SessionInfo[]> {
    return this.sessionService.listForUser(actor.id);
  }

  /** Revokes one of the actor's OWN sessions. Someone else's session id gives 404. */
  async revokeSession(
    actor: AuthenticatedUser,
    sessionId: string,
    meta: RequestMeta,
  ): Promise<void> {
    if (!(await this.sessionService.belongsTo(sessionId, actor.id))) {
      throw AuthErrors.sessionNotFound();
    }
    await this.sessionService.revoke(sessionId, actor.id);
    await this.audit.record({
      action: AuditAction.AUTH_SESSION_REVOKED,
      actorId: actor.id,
      meta,
      metadata: { sessionId },
    });
  }

  /** Changes the password and logs the user out of ALL sessions. */
  async changePassword(
    actor: AuthenticatedUser,
    dto: ChangePasswordDto,
    meta: RequestMeta,
  ): Promise<void> {
    const user = await this.usersService.findByIdWithPassword(actor.id);
    if (!user || !(await this.passwordHasher.verify(user.passwordHash, dto.currentPassword))) {
      throw AuthErrors.invalidCurrentPassword();
    }
    if (dto.currentPassword === dto.newPassword) {
      throw AuthErrors.passwordUnchanged();
    }

    await this.usersService.updatePasswordHash(
      user.id,
      await this.passwordHasher.hash(dto.newPassword),
    );
    await this.sessionService.revokeAllForUser(user.id);
    await this.audit.record({ action: AuditAction.AUTH_PASSWORD_CHANGED, actorId: user.id, meta });
  }

  // ---------- Forgot / reset password ----------

  /**
   * Starts the "forgot password" flow. The work is deliberately NOT awaited: the HTTP
   * response must look and take the same whether or not the e-mail exists, otherwise
   * attackers could find out which addresses have an account (user enumeration).
   */
  requestPasswordReset(email: string, meta: RequestMeta): void {
    void this.sendPasswordReset(normalizeEmail(email), meta).catch((error: unknown) =>
      this.logger.error({ err: error }, 'Password reset request failed'),
    );
  }

  /** The awaited part of `requestPasswordReset` (public for unit tests). */
  async sendPasswordReset(email: string, meta: RequestMeta): Promise<void> {
    if (!(await this.passwordReset.registerRequest(email))) {
      return; // hourly limit for this address reached: silently ignore
    }
    const user = await this.usersService.findByEmail(email);
    if (!user?.isActive) {
      await this.audit.record({
        action: AuditAction.AUTH_PASSWORD_RESET_REQUESTED,
        meta,
        metadata: { emailHash: sha256(email), outcome: 'unknown_or_inactive' },
      });
      return;
    }

    const token = await this.passwordReset.createToken(user.id);
    await this.events.emitAsync(
      AuthEvents.PASSWORD_RESET_REQUESTED,
      new PasswordResetRequestedEvent(
        user.id,
        user.email,
        user.fullName,
        user.preferredLanguage,
        token,
        PASSWORD_RESET_TTL_SECONDS / 60,
      ),
    );
    await this.audit.record({
      action: AuditAction.AUTH_PASSWORD_RESET_REQUESTED,
      actorId: user.id,
      meta,
      metadata: { outcome: 'sent' },
    });
  }

  /** Sets a new password with a one-time token and logs the user out everywhere. */
  async resetPassword(dto: ResetPasswordDto, meta: RequestMeta): Promise<void> {
    const userId = await this.passwordReset.consume(dto.token);
    const user = userId ? await this.usersService.findById(userId) : null;
    if (!user?.isActive) {
      throw AuthErrors.resetTokenInvalid();
    }

    await this.usersService.updatePasswordHash(
      user.id,
      await this.passwordHasher.hash(dto.newPassword),
    );
    await this.sessionService.revokeAllForUser(user.id);
    await this.loginAttempts.reset(user.email);
    await this.audit.record({ action: AuditAction.AUTH_PASSWORD_RESET, actorId: user.id, meta });
  }

  // ---------- Helpers ----------

  private async completeLogin(
    user: User,
    email: string,
    epoch: number,
    meta: RequestMeta,
    metadata: { method: 'password'; mfa?: MfaMethod },
  ): Promise<AuthResult> {
    await this.loginAttempts.reset(email);
    await this.usersService.markLoggedIn(user.id);

    const session = await this.sessionService.create(user.id, meta);
    // If all sessions were revoked while this login was running (password changed,
    // account deactivated, MFA reset), the credentials we checked may be outdated.
    if ((await this.sessionService.getEpoch(user.id)) !== epoch) {
      await this.sessionService.revoke(session.sessionId, user.id);
      throw AuthErrors.invalidCredentials();
    }
    const tokens = await this.issueTokens(
      user,
      session.sessionId,
      session.refreshJti,
      session.expiresInSeconds,
    );

    await this.audit.record({
      action: AuditAction.AUTH_LOGIN_SUCCESS,
      actorId: user.id,
      meta,
      metadata,
    });
    return { user, access: await this.accessControl.getUserAccess(user.id), tokens };
  }

  private async issueTokens(
    user: User,
    sessionId: string,
    refreshJti: string,
    refreshExpiresInSeconds: number,
  ): Promise<IssuedTokens> {
    const [accessToken, refreshToken] = await Promise.all([
      this.tokenService.signAccessToken({ sub: user.id, sid: sessionId }),
      this.tokenService.signRefreshToken(
        { sub: user.id, sid: sessionId, jti: refreshJti },
        refreshExpiresInSeconds,
      ),
    ]);
    return {
      accessToken,
      refreshToken,
      accessTokenExpiresIn: Math.min(this.accessTtlSeconds, refreshExpiresInSeconds),
      refreshTokenExpiresIn: refreshExpiresInSeconds,
    };
  }

  private async rejectLogin(
    email: string,
    userId: string | null,
    reason: string,
    meta: RequestMeta,
  ): Promise<never> {
    // The attempt was already counted by registerAttempt().
    await this.audit.record({
      action: AuditAction.AUTH_LOGIN_FAILED,
      actorId: userId,
      meta,
      metadata: { reason, emailHash: sha256(email) },
    });
    throw AuthErrors.invalidCredentials();
  }
}
