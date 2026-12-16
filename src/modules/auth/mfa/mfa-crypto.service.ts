import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../../config/configuration.js';

const VERSION = 'v1';
const IV_BYTES = 12;
const KEY_BYTES = 32;

function deriveKey(keyMaterial: string, purpose: string): Buffer {
  return Buffer.from(hkdfSync('sha256', keyMaterial, '', `mfa:${purpose}:${VERSION}`, KEY_BYTES));
}

/**
 * Protects MFA data at rest.
 *
 *  - TOTP secrets: AES-256-GCM (confidentiality + integrity). The user id is bound as
 *    additional authenticated data, so an encrypted secret copied to another user's row in
 *    the database does not decrypt.
 *  - Recovery codes: stored only as HMAC-SHA256 (keyed, so a leaked database alone does not
 *    allow brute-forcing them offline).
 *
 * Both keys are derived from MFA_ENCRYPTION_KEY with HKDF (one key per purpose).
 */
@Injectable()
export class MfaCryptoService {
  private readonly encryptionKey: Buffer;
  private readonly recoveryKey: Buffer;

  constructor(config: ConfigService<AppConfig, true>) {
    const { keyMaterial } = config.get('auth.mfa', { infer: true });
    this.encryptionKey = deriveKey(keyMaterial, 'totp-secret');
    this.recoveryKey = deriveKey(keyMaterial, 'recovery-code');
  }

  /** `v1.<iv>.<tag>.<ciphertext>` (base64url). */
  encryptSecret(secret: string, userId: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    cipher.setAAD(Buffer.from(userId));
    const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    return [VERSION, iv, cipher.getAuthTag(), ciphertext]
      .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
      .join('.');
  }

  /** Throws when the value was tampered with, belongs to another user or used another key. */
  decryptSecret(payload: string, userId: string): string {
    const [version, iv, tag, ciphertext] = payload.split('.');
    if (version !== VERSION || !iv || !tag || !ciphertext) {
      throw new Error('Unsupported MFA secret format');
    }
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.encryptionKey,
      Buffer.from(iv, 'base64url'),
      { authTagLength: 16 },
    );
    decipher.setAAD(Buffer.from(userId));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertext, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }

  /** `code` must already be normalized (see `normalizeRecoveryCode`). */
  hashRecoveryCode(code: string, userId: string): string {
    return createHmac('sha256', this.recoveryKey).update(`${userId}:${code}`).digest('hex');
  }
}
