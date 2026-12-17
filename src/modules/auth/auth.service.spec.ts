import type { ConfigService } from '@nestjs/config';
import type { EventEmitter2 } from '@nestjs/event-emitter';
import type { AuthenticatedUser } from '#common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '#common/interfaces/request-meta.interface.js';
import type { AppConfig } from '#config/configuration.js';
import type { AccessControlService } from '#modules/access-control/access-control.service.js';
import { AuditAction } from '#modules/audit/audit-action.enum.js';
import type { AuditService } from '#modules/audit/audit.service.js';
import type { User } from '#modules/users/entities/user.entity.js';
import type { UsersService } from '#modules/users/users.service.js';
import { AuthEvents } from './auth.events.js';
import { AuthService, type AuthResult, type LoginResult } from './auth.service.js';
import type { MfaChallengeService } from './mfa/mfa-challenge.service.js';
import type { MfaService } from './mfa/mfa.service.js';
import type { LoginAttemptService } from './services/login-attempt.service.js';
import type { PasswordResetService } from './services/password-reset.service.js';
import type { SessionService } from './services/session.service.js';
import type { TokenService } from './services/token.service.js';

const meta: RequestMeta = { ip: '10.0.0.1', userAgent: 'vitest', requestId: 'req-12345678' };

const activeUser = {
  id: 'user-1',
  email: 'budi@example.com',
  fullName: 'Budi',
  preferredLanguage: 'id',
  passwordHash: 'hash',
  roles: [],
  isActive: true,
} as unknown as User;

const mfaUser = { ...activeUser, mfaEnabledAt: new Date('2026-01-01T00:00:00Z') } as User;

const challenge = { userId: 'user-1', email: 'budi@example.com', epoch: 0 };

/** Narrows a login result to a completed sign-in (fails the test otherwise). */
function asSession(result: LoginResult): AuthResult {
  if ('mfaRequired' in result) {
    throw new Error('expected a session, got an MFA challenge');
  }
  return result;
}

const actor: AuthenticatedUser = {
  id: 'user-1',
  sessionId: 'sid-1',
  roles: ['user'],
  permissions: [],
};

function setup() {
  const usersService = {
    findByEmail: vi.fn(),
    findByEmailWithPassword: vi.fn(),
    findById: vi.fn(),
    markLoggedIn: vi.fn(),
    updatePasswordHash: vi.fn(),
  };
  const passwordHasher = {
    verify: vi.fn(),
    verifyDummy: vi.fn(),
    needsRehash: vi.fn().mockReturnValue(false),
    hash: vi.fn(),
  };
  const tokenService = {
    signAccessToken: vi.fn().mockResolvedValue('access'),
    signRefreshToken: vi.fn().mockResolvedValue('refresh'),
    verifyRefreshToken: vi.fn(),
  };
  const sessionService = {
    create: vi
      .fn()
      .mockResolvedValue({ sessionId: 'sid-1', refreshJti: 'jti-1', expiresInSeconds: 3600 }),
    rotate: vi.fn(),
    revoke: vi.fn(),
    revokeAllForUser: vi.fn(),
    getEpoch: vi.fn().mockResolvedValue(0),
    belongsTo: vi.fn(),
  };
  const loginAttempts = {
    registerAttempt: vi.fn().mockResolvedValue({ allowed: true, retryAfterSeconds: 0 }),
    reset: vi.fn(),
  };
  const passwordReset = {
    registerRequest: vi.fn().mockResolvedValue(true),
    createToken: vi.fn().mockResolvedValue('reset-token'),
    consume: vi.fn(),
  };
  const mfa = { verifyCode: vi.fn() };
  const mfaChallenges = {
    create: vi.fn().mockResolvedValue({ token: 'challenge-token', expiresInSeconds: 300 }),
    find: vi.fn(),
    registerFailure: vi.fn(),
    consume: vi.fn().mockResolvedValue(true),
    discard: vi.fn(),
  };
  const accessControl = {
    getUserAccess: vi.fn().mockResolvedValue({ roles: ['user'], permissions: [] }),
  };
  const audit = { record: vi.fn() };
  const events = { emitAsync: vi.fn() };
  const config = { get: vi.fn().mockReturnValue(900) };

  const service = new AuthService(
    usersService as unknown as UsersService,
    passwordHasher,
    tokenService as unknown as TokenService,
    sessionService as unknown as SessionService,
    loginAttempts as unknown as LoginAttemptService,
    passwordReset as unknown as PasswordResetService,
    mfa as unknown as MfaService,
    mfaChallenges as unknown as MfaChallengeService,
    accessControl as unknown as AccessControlService,
    audit as unknown as AuditService,
    events as unknown as EventEmitter2,
    config as unknown as ConfigService<AppConfig, true>,
  );
  return {
    service,
    usersService,
    passwordHasher,
    sessionService,
    loginAttempts,
    passwordReset,
    mfa,
    mfaChallenges,
    accessControl,
    audit,
    events,
    tokenService,
  };
}

describe('AuthService', () => {
  describe('two-factor login', () => {
    it('asks for the second factor instead of creating a session', async () => {
      const {
        service,
        usersService,
        passwordHasher,
        loginAttempts,
        sessionService,
        mfaChallenges,
      } = setup();
      usersService.findByEmailWithPassword.mockResolvedValue(mfaUser);
      passwordHasher.verify.mockResolvedValue(true);

      const result = await service.login({ email: mfaUser.email, password: 'secret' }, meta);

      expect(result).toEqual({
        mfaRequired: true,
        challengeToken: 'challenge-token',
        expiresInSeconds: 300,
      });
      expect(mfaChallenges.create).toHaveBeenCalledWith(challenge);
      expect(sessionService.create).not.toHaveBeenCalled();
      // Password and code guesses share the lockout budget: not reset yet.
      expect(loginAttempts.reset).not.toHaveBeenCalled();
    });

    it('rejects an unknown or expired challenge', async () => {
      const { service, mfaChallenges, mfa } = setup();
      mfaChallenges.find.mockResolvedValue(null);

      await expect(service.verifyMfaLogin('nope', '123456', meta)).rejects.toMatchObject({
        code: 'AUTH_MFA_CHALLENGE_EXPIRED',
      });
      await expect(service.verifyMfaLogin(undefined, '123456', meta)).rejects.toMatchObject({
        code: 'AUTH_MFA_CHALLENGE_EXPIRED',
      });
      expect(mfa.verifyCode).not.toHaveBeenCalled();
    });

    it('counts a wrong code against the challenge and the account', async () => {
      const { service, usersService, mfaChallenges, mfa, loginAttempts, sessionService, audit } =
        setup();
      mfaChallenges.find.mockResolvedValue(challenge);
      usersService.findById.mockResolvedValue(mfaUser);
      mfa.verifyCode.mockResolvedValue(null);

      await expect(service.verifyMfaLogin('tok', '000000', meta)).rejects.toMatchObject({
        code: 'AUTH_MFA_INVALID_CODE',
      });
      expect(loginAttempts.registerAttempt).toHaveBeenCalledWith('budi@example.com');
      expect(mfaChallenges.registerFailure).toHaveBeenCalledWith('tok');
      expect(mfaChallenges.consume).not.toHaveBeenCalled();
      expect(sessionService.create).not.toHaveBeenCalled();
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: AuditAction.AUTH_MFA_FAILED, actorId: 'user-1' }),
      );
    });

    it('signs in with a valid code and resets the attempt counter', async () => {
      const { service, usersService, mfaChallenges, mfa, loginAttempts, sessionService, audit } =
        setup();
      mfaChallenges.find.mockResolvedValue(challenge);
      usersService.findById.mockResolvedValue(mfaUser);
      mfa.verifyCode.mockResolvedValue('totp');

      const result = await service.verifyMfaLogin('tok', '123456', meta);

      expect(result.tokens).toMatchObject({ accessToken: 'access', refreshToken: 'refresh' });
      expect(mfaChallenges.consume).toHaveBeenCalledWith('tok');
      expect(sessionService.create).toHaveBeenCalledWith('user-1', meta);
      expect(loginAttempts.reset).toHaveBeenCalledWith('budi@example.com');
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: AuditAction.AUTH_LOGIN_SUCCESS,
          metadata: expect.objectContaining({ mfa: 'totp' }) as unknown,
        }),
      );
    });

    it('audits the use of a recovery code', async () => {
      const { service, usersService, mfaChallenges, mfa, audit } = setup();
      mfaChallenges.find.mockResolvedValue(challenge);
      usersService.findById.mockResolvedValue(mfaUser);
      mfa.verifyCode.mockResolvedValue('recovery-code');

      await service.verifyMfaLogin('tok', 'ABCDE-FGHIJ', meta);

      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: AuditAction.AUTH_MFA_RECOVERY_CODE_USED }),
      );
    });

    it('lets only one of two parallel valid requests win', async () => {
      const { service, usersService, mfaChallenges, mfa, sessionService } = setup();
      mfaChallenges.find.mockResolvedValue(challenge);
      usersService.findById.mockResolvedValue(mfaUser);
      mfa.verifyCode.mockResolvedValue('totp');
      mfaChallenges.consume.mockResolvedValue(false);

      await expect(service.verifyMfaLogin('tok', '123456', meta)).rejects.toMatchObject({
        code: 'AUTH_MFA_CHALLENGE_EXPIRED',
      });
      expect(sessionService.create).not.toHaveBeenCalled();
    });

    it('ends the challenge when the account is locked', async () => {
      const { service, mfaChallenges, loginAttempts, mfa } = setup();
      mfaChallenges.find.mockResolvedValue(challenge);
      loginAttempts.registerAttempt.mockResolvedValue({ allowed: false, retryAfterSeconds: 60 });

      await expect(service.verifyMfaLogin('tok', '123456', meta)).rejects.toMatchObject({
        code: 'AUTH_ACCOUNT_LOCKED',
      });
      expect(mfaChallenges.discard).toHaveBeenCalledWith('tok');
      expect(mfa.verifyCode).not.toHaveBeenCalled();
    });

    it('ends the challenge when MFA was reset or the account deactivated meanwhile', async () => {
      const { service, usersService, mfaChallenges, mfa } = setup();
      mfaChallenges.find.mockResolvedValue(challenge);

      for (const user of [activeUser, { ...mfaUser, isActive: false }, null]) {
        usersService.findById.mockResolvedValue(user);
        await expect(service.verifyMfaLogin('tok', '123456', meta)).rejects.toMatchObject({
          code: 'AUTH_MFA_CHALLENGE_EXPIRED',
        });
      }
      expect(mfaChallenges.discard).toHaveBeenCalledTimes(3);
      expect(mfa.verifyCode).not.toHaveBeenCalled();
    });

    it('restarts every session after MFA is enabled', async () => {
      const { service, usersService, sessionService } = setup();
      usersService.findById.mockResolvedValue(mfaUser);

      const result = await service.restartSessionsAfterMfaEnabled(actor, meta);

      expect(sessionService.revokeAllForUser).toHaveBeenCalledWith('user-1');
      expect(sessionService.create).toHaveBeenCalledWith('user-1', meta);
      expect(result.tokens).toMatchObject({ accessToken: 'access' });
    });
  });
  describe('login', () => {
    it('logs in with valid credentials and creates a session', async () => {
      const { service, usersService, passwordHasher, loginAttempts, audit } = setup();
      usersService.findByEmailWithPassword.mockResolvedValue(activeUser);
      passwordHasher.verify.mockResolvedValue(true);

      const result = asSession(
        await service.login({ email: 'Budi@Example.com', password: 'secret' }, meta),
      );

      expect(result.tokens).toMatchObject({ accessToken: 'access', refreshToken: 'refresh' });
      expect(result.access).toEqual({ roles: ['user'], permissions: [] });
      expect(loginAttempts.reset).toHaveBeenCalledWith('budi@example.com');
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: AuditAction.AUTH_LOGIN_SUCCESS }),
      );
    });

    it('returns the SAME error for unknown e-mail and wrong password (no user enumeration)', async () => {
      const { service, usersService, passwordHasher } = setup();

      usersService.findByEmailWithPassword.mockResolvedValue(null);
      const unknownEmail = service.login({ email: 'x@example.com', password: 'p' }, meta);
      await expect(unknownEmail).rejects.toMatchObject({ code: 'AUTH_INVALID_CREDENTIALS' });
      expect(passwordHasher.verifyDummy).toHaveBeenCalled();

      usersService.findByEmailWithPassword.mockResolvedValue(activeUser);
      passwordHasher.verify.mockResolvedValue(false);
      const wrongPassword = service.login({ email: activeUser.email, password: 'p' }, meta);
      await expect(wrongPassword).rejects.toMatchObject({ code: 'AUTH_INVALID_CREDENTIALS' });
    });

    it('counts the attempt BEFORE checking the password (no parallel brute force)', async () => {
      const { service, usersService, passwordHasher, loginAttempts } = setup();
      usersService.findByEmailWithPassword.mockResolvedValue(activeUser);
      passwordHasher.verify.mockResolvedValue(false);

      await expect(
        service.login({ email: activeUser.email, password: 'x' }, meta),
      ).rejects.toThrow();
      expect(loginAttempts.registerAttempt).toHaveBeenCalledWith(activeUser.email);
      expect(loginAttempts.registerAttempt.mock.invocationCallOrder[0]).toBeLessThan(
        passwordHasher.verify.mock.invocationCallOrder[0] ?? 0,
      );
      expect(loginAttempts.reset).not.toHaveBeenCalled();
    });

    it('discards the new session when all sessions were revoked during the login', async () => {
      const { service, usersService, passwordHasher, sessionService } = setup();
      usersService.findByEmailWithPassword.mockResolvedValue(activeUser);
      passwordHasher.verify.mockResolvedValue(true);
      // Password changed between the password check and the session creation.
      sessionService.getEpoch.mockResolvedValueOnce(0).mockResolvedValueOnce(1);

      await expect(
        service.login({ email: activeUser.email, password: 'old-password' }, meta),
      ).rejects.toMatchObject({ code: 'AUTH_INVALID_CREDENTIALS' });
      expect(sessionService.revoke).toHaveBeenCalledWith('sid-1', activeUser.id);
    });

    it('rejects a locked account without checking the password', async () => {
      const { service, loginAttempts, usersService } = setup();
      loginAttempts.registerAttempt.mockResolvedValue({ allowed: false, retryAfterSeconds: 120 });

      await expect(
        service.login({ email: activeUser.email, password: 'x' }, meta),
      ).rejects.toMatchObject({
        code: 'AUTH_ACCOUNT_LOCKED',
      });
      expect(usersService.findByEmailWithPassword).not.toHaveBeenCalled();
    });

    it('rejects an inactive account', async () => {
      const { service, usersService, passwordHasher, sessionService } = setup();
      usersService.findByEmailWithPassword.mockResolvedValue({ ...activeUser, isActive: false });
      passwordHasher.verify.mockResolvedValue(true);

      await expect(
        service.login({ email: activeUser.email, password: 'x' }, meta),
      ).rejects.toMatchObject({
        code: 'AUTH_ACCOUNT_INACTIVE',
      });
      expect(sessionService.create).not.toHaveBeenCalled();
    });
  });

  describe('refresh', () => {
    it('revokes ALL sessions when a used refresh token is replayed', async () => {
      const { service, tokenService, sessionService, audit } = setup();
      tokenService.verifyRefreshToken.mockResolvedValue({
        sub: 'user-1',
        sid: 'sid-1',
        jti: 'old-jti',
        typ: 'refresh',
      });
      sessionService.rotate.mockResolvedValue({ status: 'reused' });

      await expect(service.refresh('stolen-token', meta)).rejects.toMatchObject({
        code: 'AUTH_SESSION_EXPIRED',
      });
      expect(sessionService.revokeAllForUser).toHaveBeenCalledWith('user-1');
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: AuditAction.AUTH_REFRESH_TOKEN_REUSED }),
      );
    });

    it('rejects a missing or invalid refresh token', async () => {
      const { service, tokenService } = setup();
      tokenService.verifyRefreshToken.mockResolvedValue(null);

      await expect(service.refresh(undefined, meta)).rejects.toMatchObject({
        code: 'AUTH_SESSION_EXPIRED',
      });
      await expect(service.refresh('garbage', meta)).rejects.toMatchObject({
        code: 'AUTH_SESSION_EXPIRED',
      });
    });
  });

  describe('forgot / reset password', () => {
    it('sends a reset link to an active user', async () => {
      const { service, usersService, passwordReset, events } = setup();
      usersService.findByEmail.mockResolvedValue(activeUser);

      await service.sendPasswordReset(activeUser.email, meta);

      expect(passwordReset.createToken).toHaveBeenCalledWith(activeUser.id);
      expect(events.emitAsync).toHaveBeenCalledWith(
        AuthEvents.PASSWORD_RESET_REQUESTED,
        expect.objectContaining({ userId: activeUser.id, token: 'reset-token' }),
      );
    });

    it('does nothing visible for an unknown e-mail (no enumeration)', async () => {
      const { service, usersService, passwordReset, events } = setup();
      usersService.findByEmail.mockResolvedValue(null);

      await service.sendPasswordReset('nobody@example.com', meta);

      expect(passwordReset.createToken).not.toHaveBeenCalled();
      expect(events.emitAsync).not.toHaveBeenCalled();
    });

    it('stops after the hourly limit per address', async () => {
      const { service, usersService, passwordReset } = setup();
      passwordReset.registerRequest.mockResolvedValue(false);

      await service.sendPasswordReset(activeUser.email, meta);

      expect(usersService.findByEmail).not.toHaveBeenCalled();
      expect(passwordReset.createToken).not.toHaveBeenCalled();
    });

    it('resets the password with a valid token and revokes every session', async () => {
      const { service, usersService, passwordReset, passwordHasher, sessionService } = setup();
      passwordReset.consume.mockResolvedValue(activeUser.id);
      usersService.findById.mockResolvedValue(activeUser);
      passwordHasher.hash.mockResolvedValue('new-hash');

      await service.resetPassword({ token: 't', newPassword: 'N3w-Passw0rd!x' }, meta);

      expect(usersService.updatePasswordHash).toHaveBeenCalledWith(activeUser.id, 'new-hash');
      expect(sessionService.revokeAllForUser).toHaveBeenCalledWith(activeUser.id);
    });

    it('rejects an invalid or used token', async () => {
      const { service, passwordReset, usersService } = setup();
      passwordReset.consume.mockResolvedValue(null);

      await expect(
        service.resetPassword({ token: 'used', newPassword: 'N3w-Passw0rd!x' }, meta),
      ).rejects.toMatchObject({ code: 'AUTH_RESET_TOKEN_INVALID' });
      expect(usersService.updatePasswordHash).not.toHaveBeenCalled();
    });
  });

  describe('sessions', () => {
    it("cannot revoke someone else's session (404, not 403)", async () => {
      const { service, sessionService } = setup();
      sessionService.belongsTo.mockResolvedValue(false);

      await expect(service.revokeSession(actor, 'foreign-sid', meta)).rejects.toMatchObject({
        code: 'AUTH_SESSION_NOT_FOUND',
      });
      expect(sessionService.revoke).not.toHaveBeenCalled();
    });
  });
});
