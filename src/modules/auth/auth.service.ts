import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { normalizeEmail } from '../../common/database/query.utils.js';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import { sha256 } from '../../common/security/crypto.util.js';
import { PasswordHasher } from '../../common/security/password-hasher.service.js';
import type { AppConfig } from '../../config/configuration.js';
import { AuditAction } from '../audit/audit-action.enum.js';
import { AuditService } from '../audit/audit.service.js';
import type { User } from '../users/entities/user.entity.js';
import { UsersService } from '../users/users.service.js';
import { AuthErrors } from './auth.errors.js';
import type { ChangePasswordDto } from './dto/change-password.dto.js';
import type { LoginDto } from './dto/login.dto.js';
import type { IssuedTokens } from './interfaces/token-payload.interface.js';
import { LoginAttemptService } from './services/login-attempt.service.js';
import { SessionService } from './services/session.service.js';
import { TokenService } from './services/token.service.js';

export interface AuthResult {
  user: User;
  tokens: IssuedTokens;
}

@Injectable()
export class AuthService {
  private readonly accessTtlSeconds: number;

  constructor(
    private readonly usersService: UsersService,
    private readonly passwordHasher: PasswordHasher,
    private readonly tokenService: TokenService,
    private readonly sessionService: SessionService,
    private readonly loginAttempts: LoginAttemptService,
    private readonly audit: AuditService,
    config: ConfigService<AppConfig, true>,
  ) {
    this.accessTtlSeconds = config.get('auth.accessTtlSeconds', { infer: true });
  }

  async login(dto: LoginDto, meta: RequestMeta): Promise<AuthResult> {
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

    await this.loginAttempts.reset(email);
    if (this.passwordHasher.needsRehash(user.passwordHash)) {
      await this.usersService.updatePasswordHash(
        user.id,
        await this.passwordHasher.hash(dto.password),
      );
    }
    await this.usersService.markLoggedIn(user.id);

    const session = await this.sessionService.create(user.id, meta);
    // If all sessions were revoked while this login was running (password changed,
    // account deactivated), the password we checked may be outdated: discard the session.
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

    await this.audit.record({ action: AuditAction.AUTH_LOGIN_SUCCESS, actorId: user.id, meta });
    return { user, tokens };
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
    if (!user || !user.isActive) {
      await this.sessionService.revoke(payload.sid, payload.sub);
      throw AuthErrors.sessionExpired();
    }

    const tokens = await this.issueTokens(user, payload.sid, newJti, rotation.remainingSeconds);
    return { user, tokens };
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

  async getProfile(user: AuthenticatedUser): Promise<User> {
    return this.usersService.getById(user.id);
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

  private async issueTokens(
    user: User,
    sessionId: string,
    refreshJti: string,
    refreshExpiresInSeconds: number,
  ): Promise<IssuedTokens> {
    const [accessToken, refreshToken] = await Promise.all([
      this.tokenService.signAccessToken({ sub: user.id, sid: sessionId, role: user.role }),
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
