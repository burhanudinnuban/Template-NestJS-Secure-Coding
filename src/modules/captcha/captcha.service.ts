import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { AppConfig } from '../../config/configuration.js';
import { InjectRedis } from '../../infrastructure/redis/redis.constants.js';
import {
  type CaptchaChallenge,
  checkSolution,
  createChallenge,
  deriveCaptchaKey,
  MAX_SOLUTION_LENGTH,
} from './captcha.crypto.js';

/** Failed sign-ins from one IP within the window that make its challenges harder. */
export const CAPTCHA_ESCALATION_THRESHOLD = 5;
export const CAPTCHA_ESCALATION_WINDOW_SECONDS = 15 * 60;
/**
 * Difficulty multiplier for such IPs (4x the work per attempt). Kept moderate on purpose: an
 * office behind one NAT address shares the counter, and slow phones must still get through.
 */
export const CAPTCHA_ESCALATION_FACTOR = 4;

const usedKey = (salt: string) => `captcha:used:${salt}`;
const failuresKey = (ip: string) => `captcha:failures:${ip}`;

/**
 * Issues and verifies proof-of-work challenges (see captcha.crypto.ts for the scheme).
 * Protects the anonymous endpoints from automated abuse (credential stuffing, mass reset
 * e-mails) on top of the rate limits and the account lockout — each attempt costs CPU time.
 */
@Injectable()
export class CaptchaService {
  readonly enabled: boolean;
  private readonly key: Buffer;
  private readonly maxNumber: number;
  private readonly ttlMs: number;

  constructor(
    config: ConfigService<AppConfig, true>,
    @InjectRedis() private readonly redis: Redis,
  ) {
    const { enabled, maxNumber, ttlSeconds, keyMaterial } = config.get('captcha', { infer: true });
    this.enabled = enabled;
    this.key = deriveCaptchaKey(keyMaterial);
    this.maxNumber = maxNumber;
    this.ttlMs = ttlSeconds * 1000;
  }

  /** A new challenge — harder for an IP that recently failed to sign in many times. */
  async issue(ip: string | null): Promise<CaptchaChallenge> {
    const escalate = ip !== null && (await this.recentFailures(ip)) >= CAPTCHA_ESCALATION_THRESHOLD;
    const maxNumber = escalate ? this.maxNumber * CAPTCHA_ESCALATION_FACTOR : this.maxNumber;
    return createChallenge(this.key, maxNumber, Date.now() + this.ttlMs);
  }

  /**
   * True only for a correct, unexpired solution that was never used before. The first request
   * presenting a solution consumes it (atomic SET NX), so a solved challenge cannot be replayed
   * or shared between parallel requests.
   */
  async verify(solution: string): Promise<boolean> {
    if (solution.length > MAX_SOLUTION_LENGTH) {
      return false;
    }
    const result = checkSolution(this.key, solution, Date.now());
    if (!result.valid) {
      return false;
    }
    const ttlMs = Math.max(result.expiresAt - Date.now(), 1);
    return (await this.redis.set(usedKey(result.salt), '1', 'PX', ttlMs, 'NX')) === 'OK';
  }

  /** Called for every failed sign-in (sliding window per IP). */
  async recordFailedSignIn(ip: string): Promise<void> {
    const key = failuresKey(ip);
    await this.redis.multi().incr(key).expire(key, CAPTCHA_ESCALATION_WINDOW_SECONDS).exec();
  }

  private async recentFailures(ip: string): Promise<number> {
    return Number((await this.redis.get(failuresKey(ip))) ?? 0);
  }
}
