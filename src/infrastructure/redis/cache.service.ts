import { Injectable } from '@nestjs/common';
import { Redis } from 'ioredis';
import { InjectRedis } from './redis.constants.js';

/**
 * Simple JSON cache on top of Redis.
 *
 * Do NOT cache sensitive data (passwords, tokens, personal data) unless it is
 * really necessary, and always with a short TTL.
 *
 * @example
 *   const project = await this.cache.getOrSet(`project:${id}`, 60, () => this.repo.findById(id));
 */
@Injectable()
export class CacheService {
  private static readonly NAMESPACE = 'cache:';

  constructor(@InjectRedis() private readonly redis: Redis) {}

  async get<T>(key: string): Promise<T | null> {
    const raw = await this.redis.get(this.key(key));
    return raw === null ? null : (JSON.parse(raw) as T);
  }

  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    await this.redis.set(this.key(key), JSON.stringify(value), 'EX', ttlSeconds);
  }

  async delete(key: string): Promise<void> {
    await this.redis.del(this.key(key));
  }

  async getOrSet<T>(key: string, ttlSeconds: number, factory: () => Promise<T>): Promise<T> {
    const cached = await this.get<T>(key);
    if (cached !== null) {
      return cached;
    }
    const value = await factory();
    if (value !== null && value !== undefined) {
      await this.set(key, value, ttlSeconds);
    }
    return value;
  }

  private key(key: string): string {
    return `${CacheService.NAMESPACE}${key}`;
  }
}
