import { Injectable } from '@nestjs/common';
import { Redis } from 'ioredis';
import { generateSecureToken, sha256 } from '../../../common/security/crypto.util.js';
import { InjectRedis } from '../../../infrastructure/redis/redis.constants.js';

/** Time to enter the code after the password was accepted. */
export const MFA_CHALLENGE_TTL_SECONDS = 300;
/** Wrong codes per challenge; after that the user must enter the password again. */
const MAX_FAILURES = 5;
/** 32 random bytes, base64url. Anything else cannot be a challenge token. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** KEYS[1] = challenge. Counts a failure only while the challenge exists; deletes it at the limit. */
const REGISTER_FAILURE_SCRIPT = `
if redis.call('EXISTS', KEYS[1]) == 0 then return -1 end
local failures = redis.call('HINCRBY', KEYS[1], 'failures', 1)
if failures >= tonumber(ARGV[1]) then redis.call('DEL', KEYS[1]) end
return failures
`;

export interface MfaChallenge {
  userId: string;
  /** Normalized e-mail: the per-account lockout counter is shared with the password step. */
  email: string;
  /** Session epoch read before the password was checked (see AuthService.login). */
  epoch: number;
}

/**
 * The step between "password accepted" and "code accepted".
 *
 * The token travels in an HttpOnly cookie (never readable by JavaScript) and only its SHA-256
 * is stored. It is single use, expires after MFA_CHALLENGE_TTL_SECONDS and is destroyed
 * after MAX_FAILURES wrong codes.
 */
@Injectable()
export class MfaChallengeService {
  constructor(@InjectRedis() private readonly redis: Redis) {}

  async create(challenge: MfaChallenge): Promise<{ token: string; expiresInSeconds: number }> {
    const token = generateSecureToken(32);
    const key = this.key(token);
    await this.redis
      .multi()
      .hset(key, {
        userId: challenge.userId,
        email: challenge.email,
        epoch: String(challenge.epoch),
        failures: '0',
      })
      .expire(key, MFA_CHALLENGE_TTL_SECONDS)
      .exec();
    return { token, expiresInSeconds: MFA_CHALLENGE_TTL_SECONDS };
  }

  async find(token: string | undefined): Promise<MfaChallenge | null> {
    if (!token || !TOKEN_PATTERN.test(token)) {
      return null;
    }
    const data = await this.redis.hgetall(this.key(token));
    const epoch = Number(data.epoch);
    if (!data.userId || !data.email || !Number.isInteger(epoch)) {
      return null;
    }
    return { userId: data.userId, email: data.email, epoch };
  }

  async registerFailure(token: string): Promise<void> {
    await this.redis.eval(REGISTER_FAILURE_SCRIPT, 1, this.key(token), MAX_FAILURES);
  }

  /** Single use: only the request that actually deletes the challenge may continue. */
  async consume(token: string): Promise<boolean> {
    return (await this.redis.del(this.key(token))) === 1;
  }

  async discard(token: string): Promise<void> {
    await this.redis.del(this.key(token));
  }

  private key(token: string): string {
    return `auth:mfa-challenge:${sha256(token)}`;
  }
}
