import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { AuthenticatedUser } from '../../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../../common/interfaces/request-meta.interface.js';
import { PasswordHasher } from '../../../common/security/password-hasher.service.js';
import {
  buildOtpAuthUri,
  generateRecoveryCodes,
  generateTotpSecret,
  isTotpCodeFormat,
  normalizeRecoveryCode,
  verifyTotp,
} from '../../../common/security/totp.js';
import type { AppConfig } from '../../../config/configuration.js';
import { InjectRedis } from '../../../infrastructure/redis/redis.constants.js';
import { AccessControlService } from '../../access-control/access-control.service.js';
import { AuditAction } from '../../audit/audit-action.enum.js';
import { AuditService } from '../../audit/audit.service.js';
import { UsersService } from '../../users/users.service.js';
import { AuthErrors } from '../auth.errors.js';
import { LoginAttemptService } from '../services/login-attempt.service.js';
import { MfaCryptoService } from './mfa-crypto.service.js';

/** Time to scan the QR code and confirm the first code. */
const SETUP_TTL_SECONDS = 600;

export type MfaMethod = 'totp' | 'recovery-code';

/**
 * Two-factor authentication with an authenticator app (TOTP) plus one-time recovery codes.
 *
 * Enrolment: `beginSetup()` creates a secret (kept encrypted in Redis for 10 minutes) and
 * returns it as an otpauth URI for the QR code; `enable()` stores it only after the user
 * proved the app works by entering a valid code (and re-entered the password).
 */
@Injectable()
export class MfaService {
  private readonly logger = new Logger(MfaService.name);
  private readonly issuer: string;

  constructor(
    @InjectRedis() private readonly redis: Redis,
    private readonly users: UsersService,
    private readonly crypto: MfaCryptoService,
    private readonly passwordHasher: PasswordHasher,
    private readonly loginAttempts: LoginAttemptService,
    private readonly accessControl: AccessControlService,
    private readonly audit: AuditService,
    config: ConfigService<AppConfig, true>,
  ) {
    this.issuer = config.get('auth.mfa', { infer: true }).issuer;
  }

  async status(
    actor: AuthenticatedUser,
  ): Promise<{ enabled: boolean; required: boolean; recoveryCodesRemaining: number }> {
    const user = await this.users.getById(actor.id);
    const enabled = user.mfaEnabledAt !== null;
    return {
      enabled,
      required: actor.mfaRequired === true,
      recoveryCodesRemaining: enabled ? await this.users.countRecoveryCodes(actor.id) : 0,
    };
  }

  async beginSetup(actor: AuthenticatedUser): Promise<{ secret: string; otpauthUri: string }> {
    const user = await this.users.getById(actor.id);
    if (user.mfaEnabledAt) {
      throw AuthErrors.mfaAlreadyEnabled();
    }
    const secret = generateTotpSecret();
    await this.redis.set(
      this.setupKey(user.id),
      this.crypto.encryptSecret(secret, user.id),
      'EX',
      SETUP_TTL_SECONDS,
    );
    return { secret, otpauthUri: buildOtpAuthUri(this.issuer, user.email, secret) };
  }

  /** Returns the recovery codes — shown ONCE, only their HMACs are stored. */
  async enable(
    actor: AuthenticatedUser,
    code: string,
    currentPassword: string,
    meta: RequestMeta,
  ): Promise<string[]> {
    await this.assertPassword(actor.id, currentPassword);
    const pending = await this.redis.get(this.setupKey(actor.id));
    if (!pending) {
      throw AuthErrors.mfaSetupExpired();
    }
    const secret = this.crypto.decryptSecret(pending, actor.id);
    const step = verifyTotp(secret, code.replace(/\s/g, ''), Date.now());
    if (step === null) {
      throw AuthErrors.mfaInvalidCode();
    }

    const recoveryCodes = generateRecoveryCodes();
    const enabled = await this.users.enableMfa(
      actor.id,
      this.crypto.encryptSecret(secret, actor.id),
      step,
      this.hashCodes(recoveryCodes, actor.id),
    );
    if (!enabled) {
      throw AuthErrors.mfaAlreadyEnabled();
    }
    await this.redis.del(this.setupKey(actor.id));
    // A role may require MFA: the user's permissions change right now.
    await this.accessControl.invalidateAll();
    await this.audit.record({
      action: AuditAction.AUTH_MFA_ENABLED,
      actorId: actor.id,
      target: { type: 'user', id: actor.id },
      meta,
    });
    return recoveryCodes;
  }

  /**
   * Checks a TOTP code or a recovery code and CONSUMES it (a code works only once).
   * Returns how the user proved possession, or `null`.
   */
  async verifyCode(userId: string, rawCode: string): Promise<MfaMethod | null> {
    const state = await this.users.findMfaState(userId);
    if (!state?.mfaEnabledAt || !state.mfaSecret) {
      return null;
    }
    const code = rawCode.replace(/\s/g, '');

    if (isTotpCodeFormat(code)) {
      let secret: string;
      try {
        secret = this.crypto.decryptSecret(state.mfaSecret, userId);
      } catch {
        // Wrong/rotated MFA_ENCRYPTION_KEY or tampered row: fail closed (recovery codes or an
        // administrator reset remain possible).
        this.logger.error({ userId }, 'Stored MFA secret cannot be decrypted');
        return null;
      }
      const step = verifyTotp(secret, code, Date.now(), state.mfaLastUsedStep);
      return step !== null && (await this.users.claimMfaStep(userId, step)) ? 'totp' : null;
    }

    const recoveryCode = normalizeRecoveryCode(code);
    if (
      recoveryCode &&
      (await this.users.consumeRecoveryCode(
        userId,
        this.crypto.hashRecoveryCode(recoveryCode, userId),
      ))
    ) {
      return 'recovery-code';
    }
    return null;
  }

  async disable(
    actor: AuthenticatedUser,
    code: string,
    currentPassword: string,
    meta: RequestMeta,
  ): Promise<void> {
    if (actor.mfaRequired) {
      throw AuthErrors.mfaRequiredByRole();
    }
    await this.assertPassword(actor.id, currentPassword);
    await this.assertCode(actor.id, code, meta);
    await this.users.disableMfa(actor.id);
    await this.accessControl.invalidateAll();
    await this.audit.record({
      action: AuditAction.AUTH_MFA_DISABLED,
      actorId: actor.id,
      target: { type: 'user', id: actor.id },
      meta,
    });
  }

  async regenerateRecoveryCodes(
    actor: AuthenticatedUser,
    code: string,
    currentPassword: string,
    meta: RequestMeta,
  ): Promise<string[]> {
    await this.assertPassword(actor.id, currentPassword);
    await this.assertCode(actor.id, code, meta);
    const recoveryCodes = generateRecoveryCodes();
    await this.users.replaceRecoveryCodes(actor.id, this.hashCodes(recoveryCodes, actor.id));
    await this.audit.record({
      action: AuditAction.AUTH_MFA_RECOVERY_CODES_REGENERATED,
      actorId: actor.id,
      target: { type: 'user', id: actor.id },
      meta,
    });
    return recoveryCodes;
  }

  // ---------- Helpers ----------

  /**
   * Code check for signed-in users. Shares the per-account attempt counter with the login,
   * so a stolen session cannot be used to guess codes faster than the lockout allows.
   */
  private async assertCode(userId: string, code: string, meta: RequestMeta): Promise<void> {
    const user = await this.users.getById(userId);
    if (!user.mfaEnabledAt) {
      throw AuthErrors.mfaNotEnabled();
    }
    const attempt = await this.loginAttempts.registerAttempt(user.email);
    if (!attempt.allowed) {
      throw AuthErrors.accountLocked(attempt.retryAfterSeconds);
    }
    const method = await this.verifyCode(userId, code);
    if (!method) {
      await this.audit.record({ action: AuditAction.AUTH_MFA_FAILED, actorId: userId, meta });
      throw AuthErrors.mfaInvalidCode();
    }
    await this.loginAttempts.reset(user.email);
    if (method === 'recovery-code') {
      await this.audit.record({
        action: AuditAction.AUTH_MFA_RECOVERY_CODE_USED,
        actorId: userId,
        meta,
      });
    }
  }

  private async assertPassword(userId: string, password: string): Promise<void> {
    const user = await this.users.findByIdWithPassword(userId);
    if (!user || !(await this.passwordHasher.verify(user.passwordHash, password))) {
      throw AuthErrors.invalidCurrentPassword();
    }
  }

  private hashCodes(codes: string[], userId: string): string[] {
    return codes.map((code) =>
      this.crypto.hashRecoveryCode(normalizeRecoveryCode(code) ?? code, userId),
    );
  }

  private setupKey(userId: string): string {
    return `auth:mfa-setup:${userId}`;
  }
}
