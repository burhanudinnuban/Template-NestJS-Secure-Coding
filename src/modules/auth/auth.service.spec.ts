import type { ConfigService } from '@nestjs/config';
import { Role } from '../../common/enums/role.enum.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import type { AppConfig } from '../../config/configuration.js';
import { AuditAction } from '../audit/audit-action.enum.js';
import type { AuditService } from '../audit/audit.service.js';
import type { User } from '../users/entities/user.entity.js';
import type { UsersService } from '../users/users.service.js';
import { AuthService } from './auth.service.js';
import type { LoginAttemptService } from './services/login-attempt.service.js';
import type { SessionService } from './services/session.service.js';
import type { TokenService } from './services/token.service.js';

const meta: RequestMeta = { ip: '10.0.0.1', userAgent: 'vitest', requestId: 'req-12345678' };

const activeUser = {
  id: 'user-1',
  email: 'budi@example.com',
  passwordHash: 'hash',
  role: Role.USER,
  isActive: true,
} as User;

function setup() {
  const usersService = {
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
  };
  const loginAttempts = {
    registerAttempt: vi.fn().mockResolvedValue({ allowed: true, retryAfterSeconds: 0 }),
    reset: vi.fn(),
  };
  const audit = { record: vi.fn() };
  const config = { get: vi.fn().mockReturnValue(900) };

  const service = new AuthService(
    usersService as unknown as UsersService,
    passwordHasher,
    tokenService as unknown as TokenService,
    sessionService as unknown as SessionService,
    loginAttempts as unknown as LoginAttemptService,
    audit as unknown as AuditService,
    config as unknown as ConfigService<AppConfig, true>,
  );
  return {
    service,
    usersService,
    passwordHasher,
    sessionService,
    loginAttempts,
    audit,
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
});
