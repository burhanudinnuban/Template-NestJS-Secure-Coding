import { Injectable } from '@nestjs/common';
import { Redis } from 'ioredis';
import { generateSecureToken, sha256 } from '../../../common/security/crypto.util.js';
import { InjectRedis } from '../../../infrastructure/redis/redis.constants.js';

export const PASSWORD_RESET_TTL_SECONDS = 30 * 60;
/** Reset e-mails per address per hour (protects mailboxes from being flooded). */
const MAX_REQUESTS_PER_HOUR = 3;
/** 32 random bytes in base64url = 43 characters. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * One-time password reset tokens.
 *
 *  - 256-bit random token; only its SHA-256 hash is stored (a Redis dump does not reveal
 *    usable tokens).
 *  - Expires after 30 minutes and is deleted on first use (GETDEL = atomic, single use).
 *  - Requesting a new token invalidates the previous one.
 */
@Injectable()
export class PasswordResetService {
  constructor(@InjectRedis() private readonly redis: Redis) {}

  /** Counts a reset request for this e-mail; false when the hourly limit is reached. */
  async registerRequest(email: string): Promise<boolean> {
    const key = `auth:password-reset-requests:${sha256(email)}`;
    const results = await this.redis.multi().incr(key).expire(key, 3600, 'NX').exec();
    return Number(results?.[0]?.[1] ?? Number.POSITIVE_INFINITY) <= MAX_REQUESTS_PER_HOUR;
  }

  async createToken(userId: string): Promise<string> {
    const token = generateSecureToken(32);
    const tokenHash = sha256(token);
    const userKey = this.userKey(userId);

    const previousHash = await this.redis.get(userKey);
    const transaction = this.redis.multi();
    if (previousHash) {
      transaction.del(this.tokenKey(previousHash));
    }
    await transaction
      .set(this.tokenKey(tokenHash), userId, 'EX', PASSWORD_RESET_TTL_SECONDS)
      .set(userKey, tokenHash, 'EX', PASSWORD_RESET_TTL_SECONDS)
      .exec();
    return token;
  }

  /** Returns the user id and burns the token, or null when it is invalid/expired/used. */
  async consume(token: string): Promise<string | null> {
    if (!TOKEN_PATTERN.test(token)) {
      return null;
    }
    const tokenHash = sha256(token);
    const userId = await this.redis.getdel(this.tokenKey(tokenHash));
    if (userId) {
      await this.redis.del(this.userKey(userId));
    }
    return userId;
  }

  private tokenKey(tokenHash: string): string {
    return `auth:password-reset:${tokenHash}`;
  }

  private userKey(userId: string): string {
    return `auth:password-reset-user:${userId}`;
  }
}
