import type { ConfigService } from '@nestjs/config';
import type { EventEmitter2 } from '@nestjs/event-emitter';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import type { AppConfig } from '../../config/configuration.js';
import type { AccessControlService } from '../access-control/access-control.service.js';
import { AuditAction } from '../audit/audit-action.enum.js';
import type { AuditService } from '../audit/audit.service.js';
import type { User } from '../users/entities/user.entity.js';
import type { UsersService } from '../users/users.service.js';
import { AuthEvents } from './auth.events.js';
import { AuthService } from './auth.service.js';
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
    accessControl,
    audit,
    events,
    tokenService,
  };
}

describe('AuthService', () => {
  describe('login', () => {
    it('logs in with valid credentials and creates a session', async () => {
      const { service, usersService, passwordHasher, loginAttempts, audit } = setup();
      usersService.findByEmailWithPassword.mockResolvedValue(activeUser);
      passwordHasher.verify.mockResolvedValue(true);

      const result = await service.login({ email: 'Budi@Example.com', password: 'secret' }, meta);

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
