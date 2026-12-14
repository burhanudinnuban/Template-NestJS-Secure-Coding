import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';

/**
 * Password hashing with Argon2id (OWASP recommended algorithm).
 * Parameters follow the OWASP Password Storage Cheat Sheet minimums.
 *
 * NEVER store, log, or return plain-text passwords.
 */
@Injectable()
export class PasswordHasher {
  private static readonly OPTIONS = {
    type: argon2.argon2id,
    memoryCost: 19_456, // 19 MiB
    timeCost: 2,
    parallelism: 1,
  } as const;

  private dummyHash?: Promise<string>;

  hash(plain: string): Promise<string> {
    return argon2.hash(plain, PasswordHasher.OPTIONS);
  }

  async verify(hash: string, plain: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, plain);
    } catch {
      // Malformed hash — treat as a failed verification instead of crashing.
      return false;
    }
  }

  /** True when the hash was created with weaker parameters and should be upgraded. */
  needsRehash(hash: string): boolean {
    return argon2.needsRehash(hash, PasswordHasher.OPTIONS);
  }

  /**
   * Runs a verification against a dummy hash. Call it when the user does not exist so
   * the response time is the same as for a wrong password (prevents user enumeration).
   */
  async verifyDummy(plain: string): Promise<void> {
    this.dummyHash ??= this.hash('dummy-password-for-timing-protection');
    await this.verify(await this.dummyHash, plain);
  }
}
