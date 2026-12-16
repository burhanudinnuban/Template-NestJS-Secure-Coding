import type { ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import type { AuthenticatedUser } from '../../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../../common/interfaces/request-meta.interface.js';
import type { PasswordHasher } from '../../../common/security/password-hasher.service.js';
import {
  base32Decode,
  hotp,
  normalizeRecoveryCode,
  RECOVERY_CODE_COUNT,
  totpStep,
} from '../../../common/security/totp.js';
import type { AppConfig } from '../../../config/configuration.js';
import type { AccessControlService } from '../../access-control/access-control.service.js';
import { AuditAction } from '../../audit/audit-action.enum.js';
import type { AuditService } from '../../audit/audit.service.js';
import type { UsersService } from '../../users/users.service.js';
import type { LoginAttemptService } from '../services/login-attempt.service.js';
import { MfaCryptoService } from './mfa-crypto.service.js';
import { MfaService } from './mfa.service.js';

const USER_ID = '6f1d8a43-0000-4000-8000-000000000001';
const meta: RequestMeta = { ip: '10.0.0.1', userAgent: 'vitest', requestId: 'req-12345678' };
const actor: AuthenticatedUser = {
  id: USER_ID,
  sessionId: 'sid',
  roles: ['user'],
  permissions: [],
};

const codeAt = (secret: string, nowMs = Date.now()): string =>
  hotp(base32Decode(secret), totpStep(nowMs));

function setup() {
  const store = new Map<string, string>();
  const redis = {
    get: vi.fn((key: string) => Promise.resolve(store.get(key) ?? null)),
    set: vi.fn((key: string, value: string) => {
      store.set(key, value);
      return Promise.resolve('OK');
    }),
    del: vi.fn((key: string) => Promise.resolve(store.delete(key) ? 1 : 0)),
  };
  const config = {
    get: () => ({ keyMaterial: 'k'.repeat(32), issuer: 'Secure App' }),
  } as unknown as ConfigService<AppConfig, true>;
  const crypto = new MfaCryptoService(config);
  const users = {
    getById: vi
      .fn()
      .mockResolvedValue({ id: USER_ID, email: 'budi@example.com', mfaEnabledAt: null }),
    findByIdWithPassword: vi.fn().mockResolvedValue({ id: USER_ID, passwordHash: 'hash' }),
    countRecoveryCodes: vi.fn().mockResolvedValue(0),
    enableMfa: vi.fn().mockResolvedValue(true),
    disableMfa: vi.fn(),
    findMfaState: vi.fn(),
    claimMfaStep: vi.fn().mockResolvedValue(true),
    consumeRecoveryCode: vi.fn().mockResolvedValue(false),
    replaceRecoveryCodes: vi.fn(),
  };
  const passwordHasher = { verify: vi.fn().mockResolvedValue(true) };
  const loginAttempts = {
    registerAttempt: vi.fn().mockResolvedValue({ allowed: true, retryAfterSeconds: 0 }),
    reset: vi.fn(),
  };
  const accessControl = { invalidateAll: vi.fn() };
  const audit = { record: vi.fn() };

  const service = new MfaService(
    redis as unknown as Redis,
    users as unknown as UsersService,
    crypto,
    passwordHasher as unknown as PasswordHasher,
    loginAttempts as unknown as LoginAttemptService,
    accessControl as unknown as AccessControlService,
    audit as unknown as AuditService,
    config,
  );

  /** A user who already enabled MFA with `secret`. */
  const enrolled = (secret: string, lastUsedStep: number | null = null) => {
    const enabledAt = new Date();
    users.getById.mockResolvedValue({
      id: USER_ID,
      email: 'budi@example.com',
      mfaEnabledAt: enabledAt,
    });
    users.findMfaState.mockResolvedValue({
      id: USER_ID,
      mfaEnabledAt: enabledAt,
      mfaSecret: crypto.encryptSecret(secret, USER_ID),
      mfaLastUsedStep: lastUsedStep,
    });
  };

  return {
    service,
    store,
    redis,
    crypto,
    users,
    passwordHasher,
    loginAttempts,
    accessControl,
    audit,
    enrolled,
  };
}

describe('MfaService', () => {
  describe('enrolment', () => {
    it('keeps the pending secret encrypted and only for a limited time', async () => {
      const { service, redis, store } = setup();

      const { secret, otpauthUri } = await service.beginSetup(actor);

      expect(secret).toMatch(/^[A-Z2-7]{32}$/);
      expect(otpauthUri).toContain(`secret=${secret}`);
      expect(otpauthUri).toContain('issuer=Secure%20App');
      expect(redis.set).toHaveBeenCalledWith(
        `auth:mfa-setup:${USER_ID}`,
        expect.any(String),
        'EX',
        600,
      );
      expect([...store.values()].join()).not.toContain(secret);
    });

    it('refuses a second enrolment', async () => {
      const { service, enrolled } = setup();
      enrolled('JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP');

      await expect(service.beginSetup(actor)).rejects.toMatchObject({
        code: 'AUTH_MFA_ALREADY_ENABLED',
      });
    });

    it('enables MFA with the password and a valid code, and returns recovery codes once', async () => {
      const { service, users, crypto, accessControl, audit, store } = setup();
      const { secret } = await service.beginSetup(actor);

      const codes = await service.enable(actor, codeAt(secret), 'password', meta);

      expect(codes).toHaveLength(RECOVERY_CODE_COUNT);
      const [, storedSecret, usedStep, hashes] = users.enableMfa.mock.calls[0] as [
        string,
        string,
        number,
        string[],
      ];
      expect(crypto.decryptSecret(storedSecret, USER_ID)).toBe(secret);
      expect(usedStep).toBe(totpStep(Date.now()));
      // Only keyed hashes are stored, never the codes themselves.
      expect(hashes).toEqual(
        codes.map((code) => crypto.hashRecoveryCode(normalizeRecoveryCode(code) ?? '', USER_ID)),
      );
      expect(hashes.join()).not.toContain(codes[0]);
      expect(store.size).toBe(0);
      expect(accessControl.invalidateAll).toHaveBeenCalled();
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: AuditAction.AUTH_MFA_ENABLED }),
      );
    });

    it('refuses a wrong password, a wrong code or an expired setup', async () => {
      const { service, passwordHasher, users } = setup();
      const { secret } = await service.beginSetup(actor);

      passwordHasher.verify.mockResolvedValueOnce(false);
      await expect(service.enable(actor, codeAt(secret), 'wrong', meta)).rejects.toMatchObject({
        code: 'AUTH_INVALID_CURRENT_PASSWORD',
      });
      const wrong = codeAt(secret) === '000000' ? '111111' : '000000';
      await expect(service.enable(actor, wrong, 'password', meta)).rejects.toMatchObject({
        code: 'AUTH_MFA_INVALID_CODE',
      });
      expect(users.enableMfa).not.toHaveBeenCalled();

      const other = setup();
      await expect(other.service.enable(actor, '123456', 'password', meta)).rejects.toMatchObject({
        code: 'AUTH_MFA_SETUP_EXPIRED',
      });
    });
  });

  describe('verifyCode', () => {
    const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

    it('accepts a current TOTP code once (the step is claimed atomically)', async () => {
      const { service, users, enrolled } = setup();
      enrolled(secret);

      await expect(service.verifyCode(USER_ID, codeAt(secret))).resolves.toBe('totp');
      expect(users.claimMfaStep).toHaveBeenCalledWith(USER_ID, totpStep(Date.now()));

      users.claimMfaStep.mockResolvedValueOnce(false);
      await expect(service.verifyCode(USER_ID, codeAt(secret))).resolves.toBeNull();
    });

    it('refuses a code from an already used step', async () => {
      const { service, users, enrolled } = setup();
      enrolled(secret, totpStep(Date.now()));

      await expect(service.verifyCode(USER_ID, codeAt(secret))).resolves.toBeNull();
      expect(users.claimMfaStep).not.toHaveBeenCalled();
    });

    it('consumes a recovery code by its keyed hash', async () => {
      const { service, users, crypto, enrolled } = setup();
      enrolled(secret);
      users.consumeRecoveryCode.mockResolvedValueOnce(true);

      await expect(service.verifyCode(USER_ID, 'abcde-fghij')).resolves.toBe('recovery-code');
      expect(users.consumeRecoveryCode).toHaveBeenCalledWith(
        USER_ID,
        crypto.hashRecoveryCode('ABCDEFGHIJ', USER_ID),
      );
    });

    it('fails closed when MFA is off or the secret cannot be decrypted', async () => {
      const { service, users, enrolled } = setup();
      users.findMfaState.mockResolvedValue(null);
      await expect(service.verifyCode(USER_ID, '123456')).resolves.toBeNull();

      enrolled(secret);
      const state = (await users.findMfaState(USER_ID)) as { mfaSecret: string };
      users.findMfaState.mockResolvedValue({ ...state, mfaSecret: 'v1.broken.data.here' });
      await expect(service.verifyCode(USER_ID, codeAt(secret))).resolves.toBeNull();
      expect(users.claimMfaStep).not.toHaveBeenCalled();
    });
  });

  describe('disable and new recovery codes', () => {
    const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

    it('refuses to turn MFA off when a role requires it', async () => {
      const { service, users } = setup();

      await expect(
        service.disable({ ...actor, mfaRequired: true }, '123456', 'password', meta),
      ).rejects.toMatchObject({ code: 'AUTH_MFA_REQUIRED_BY_ROLE' });
      expect(users.disableMfa).not.toHaveBeenCalled();
    });

    it('turns MFA off with the password and a valid code', async () => {
      const { service, users, loginAttempts, accessControl, enrolled } = setup();
      enrolled(secret);

      await service.disable(actor, codeAt(secret), 'password', meta);

      expect(users.disableMfa).toHaveBeenCalledWith(USER_ID);
      expect(loginAttempts.reset).toHaveBeenCalledWith('budi@example.com');
      expect(accessControl.invalidateAll).toHaveBeenCalled();
    });

    it('counts wrong codes against the account lockout', async () => {
      const { service, users, loginAttempts, audit, enrolled } = setup();
      enrolled(secret);
      const wrong = codeAt(secret) === '000000' ? '111111' : '000000';

      await expect(service.disable(actor, wrong, 'password', meta)).rejects.toMatchObject({
        code: 'AUTH_MFA_INVALID_CODE',
      });
      expect(loginAttempts.registerAttempt).toHaveBeenCalledWith('budi@example.com');
      expect(loginAttempts.reset).not.toHaveBeenCalled();
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: AuditAction.AUTH_MFA_FAILED }),
      );

      loginAttempts.registerAttempt.mockResolvedValue({ allowed: false, retryAfterSeconds: 60 });
      await expect(service.disable(actor, codeAt(secret), 'password', meta)).rejects.toMatchObject({
        code: 'AUTH_ACCOUNT_LOCKED',
      });
      expect(users.disableMfa).not.toHaveBeenCalled();
    });

    it('replaces the recovery codes', async () => {
      const { service, users, enrolled } = setup();
      enrolled(secret);

      const codes = await service.regenerateRecoveryCodes(actor, codeAt(secret), 'password', meta);

      expect(codes).toHaveLength(RECOVERY_CODE_COUNT);
      expect(users.replaceRecoveryCodes).toHaveBeenCalledWith(USER_ID, expect.any(Array));
    });
  });

  it('reports the status', async () => {
    const { service, users, enrolled } = setup();
    await expect(service.status({ ...actor, mfaRequired: true })).resolves.toEqual({
      enabled: false,
      required: true,
      recoveryCodesRemaining: 0,
    });

    enrolled('JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP');
    users.countRecoveryCodes.mockResolvedValue(7);
    await expect(service.status(actor)).resolves.toEqual({
      enabled: true,
      required: false,
      recoveryCodesRemaining: 7,
    });
  });
});
