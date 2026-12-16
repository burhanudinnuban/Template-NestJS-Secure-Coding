import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { RequestMeta } from '../../../common/interfaces/request-meta.interface.js';
import type { AppConfig } from '../../../config/configuration.js';
import { InjectRedis } from '../../../infrastructure/redis/redis.constants.js';

interface SessionRecord {
  userId: string;
  refreshJti: string;
  createdAt: string;
  ip: string | null;
  userAgent: string | null;
}

/** A session as shown to its owner ("where am I logged in?"). */
export interface SessionInfo {
  id: string;
  createdAt: string;
  ip: string | null;
  userAgent: string | null;
}

export type RotateResult =
  { status: 'rotated'; remainingSeconds: number } | { status: 'reused' } | { status: 'missing' };

/**
 * Atomically replaces the refresh token id (compare-and-set), so two concurrent refresh
 * calls with the same token can never both succeed.
 * Returns -1 (missing), 0 (jti mismatch = reuse) or the remaining TTL in ms (rotated).
 */
const ROTATE_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return -1 end
local session = cjson.decode(raw)
if session.refreshJti ~= ARGV[1] then return 0 end
session.refreshJti = ARGV[2]
redis.call('SET', KEYS[1], cjson.encode(session), 'KEEPTTL')
return math.max(redis.call('PTTL', KEYS[1]), 1)
`;

/**
 * Deletes every session of a user AND bumps the user's session epoch in one atomic step,
 * so no session can be created "in between" and survive the revocation.
 * KEYS[1] = user-sessions set, KEYS[2] = epoch counter.
 * ARGV[1] = fully prefixed session key prefix, ARGV[2] = epoch TTL (seconds).
 */
const REVOKE_ALL_SCRIPT = `
local ids = redis.call('SMEMBERS', KEYS[1])
for _, id in ipairs(ids) do
  redis.call('DEL', ARGV[1] .. id)
end
redis.call('DEL', KEYS[1])
redis.call('INCR', KEYS[2])
redis.call('EXPIRE', KEYS[2], ARGV[2])
return #ids
`;

/**
 * Server-side sessions in Redis.
 *
 * Every access token carries a session id (`sid`) which is checked on each request,
 * so logout, password change or deactivation take effect IMMEDIATELY — even for
 * access tokens that are not expired yet.
 *
 * The session lifetime is absolute (JWT_REFRESH_TTL_SECONDS): refreshing does not extend it.
 */
@Injectable()
export class SessionService {
  private readonly ttlSeconds: number;

  constructor(
    @InjectRedis() private readonly redis: Redis,
    config: ConfigService<AppConfig, true>,
  ) {
    this.ttlSeconds = config.get('auth.refreshTtlSeconds', { infer: true });
  }

  async create(
    userId: string,
    meta: RequestMeta,
  ): Promise<{ sessionId: string; refreshJti: string; expiresInSeconds: number }> {
    const sessionId = randomUUID();
    const refreshJti = randomUUID();
    const record: SessionRecord = {
      userId,
      refreshJti,
      createdAt: new Date().toISOString(),
      ip: meta.ip,
      userAgent: meta.userAgent,
    };

    await this.redis
      .multi()
      .set(this.sessionKey(sessionId), JSON.stringify(record), 'EX', this.ttlSeconds)
      .sadd(this.userSessionsKey(userId), sessionId)
      .expire(this.userSessionsKey(userId), this.ttlSeconds)
      .exec();

    return { sessionId, refreshJti, expiresInSeconds: this.ttlSeconds };
  }

  async isActive(sessionId: string): Promise<boolean> {
    return (await this.redis.exists(this.sessionKey(sessionId))) === 1;
  }

  /** Active sessions of a user, newest first. Expired ids are pruned from the index. */
  async listForUser(userId: string): Promise<SessionInfo[]> {
    const setKey = this.userSessionsKey(userId);
    const ids = await this.redis.smembers(setKey);
    if (ids.length === 0) {
      return [];
    }
    const records = await this.redis.mget(ids.map((id) => this.sessionKey(id)));

    const sessions: SessionInfo[] = [];
    const expired: string[] = [];
    ids.forEach((id, index) => {
      const record = this.parse(records[index] ?? null);
      if (record?.userId === userId) {
        sessions.push({
          id,
          createdAt: record.createdAt,
          ip: record.ip,
          userAgent: record.userAgent,
        });
      } else {
        expired.push(id);
      }
    });
    if (expired.length > 0) {
      await this.redis.srem(setKey, ...expired);
    }
    return sessions.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /** True when the session exists AND belongs to the user (object-level authorization). */
  async belongsTo(sessionId: string, userId: string): Promise<boolean> {
    const record = this.parse(await this.redis.get(this.sessionKey(sessionId)));
    return record?.userId === userId;
  }

  async rotate(sessionId: string, expectedJti: string, newJti: string): Promise<RotateResult> {
    const result = Number(
      await this.redis.eval(ROTATE_SCRIPT, 1, this.sessionKey(sessionId), expectedJti, newJti),
    );
    if (result === -1) {
      return { status: 'missing' };
    }
    if (result === 0) {
      return { status: 'reused' };
    }
    return { status: 'rotated', remainingSeconds: Math.ceil(result / 1000) };
  }

  async revoke(sessionId: string, userId: string): Promise<void> {
    await this.redis
      .multi()
      .del(this.sessionKey(sessionId))
      .srem(this.userSessionsKey(userId), sessionId)
      .exec();
  }

  /** Logs the user out everywhere (password change, deactivation, token theft detected). */
  async revokeAllForUser(userId: string): Promise<void> {
    // Keys built inside Lua are not prefixed by ioredis automatically: pass the full prefix.
    const keyPrefix = this.redis.options.keyPrefix ?? '';
    await this.redis.eval(
      REVOKE_ALL_SCRIPT,
      2,
      this.userSessionsKey(userId),
      this.epochKey(userId),
      `${keyPrefix}${this.sessionKey('')}`,
      this.ttlSeconds,
    );
  }

  /**
   * Revocation counter of a user. Login reads it BEFORE checking the password and again
   * after creating the session: if a revocation happened in between (e.g. the password was
   * changed), the new session is discarded.
   */
  async getEpoch(userId: string): Promise<number> {
    return Number((await this.redis.get(this.epochKey(userId))) ?? 0);
  }

  private parse(raw: string | null): SessionRecord | null {
    if (!raw) {
      return null;
    }
    try {
      return JSON.parse(raw) as SessionRecord;
    } catch {
      return null;
    }
  }

  private sessionKey(sessionId: string): string {
    return `auth:session:${sessionId}`;
  }

  private userSessionsKey(userId: string): string {
    return `auth:user-sessions:${userId}`;
  }

  private epochKey(userId: string): string {
    return `auth:user-epoch:${userId}`;
  }
}
