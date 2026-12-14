import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import { sha256 } from '../../../common/security/crypto.util.js';
import type { AppConfig } from '../../../config/configuration.js';
import { InjectRedis } from '../../../infrastructure/redis/redis.constants.js';

export interface AttemptResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

/**
 * Brute-force protection per account: at most AUTH_MAX_LOGIN_ATTEMPTS login attempts per
 * AUTH_LOCKOUT_SECONDS window. (Per-IP limits are enforced separately by the rate limiter.)
 *
 * Every attempt is counted ATOMICALLY and BEFORE the password is checked, so firing many
 * requests in parallel cannot buy more guesses. A successful login resets the counter.
 * The e-mail is hashed in the Redis key so no personal data is stored in key names.
 */
@Injectable()
export class LoginAttemptService {
  private readonly maxAttempts: number;
  private readonly lockoutSeconds: number;

  constructor(
    @InjectRedis() private readonly redis: Redis,
    config: ConfigService<AppConfig, true>,
  ) {
    const auth = config.get('auth', { infer: true });
    this.maxAttempts = auth.maxLoginAttempts;
    this.lockoutSeconds = auth.lockoutSeconds;
  }

  async registerAttempt(email: string): Promise<AttemptResult> {
    const key = this.key(email);
    // MULTI is atomic: the window starts at the first attempt (NX = keep an existing expiry).
    const results = await this.redis
      .multi()
      .incr(key)
      .expire(key, this.lockoutSeconds, 'NX')
      .ttl(key)
      .exec();
    const attempts = Number(results?.[0]?.[1] ?? Number.POSITIVE_INFINITY);
    const ttl = Number(results?.[2]?.[1] ?? this.lockoutSeconds);

    if (attempts > this.maxAttempts) {
      return { allowed: false, retryAfterSeconds: Math.max(ttl, 1) };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  async reset(email: string): Promise<void> {
    await this.redis.del(this.key(email));
  }

  private key(email: string): string {
    return `auth:login-attempts:${sha256(email)}`;
  }
}
