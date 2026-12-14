import { Global, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { AppConfig } from '../../config/configuration.js';
import { CacheService } from './cache.service.js';
import { InjectRedis, REDIS_CLIENT } from './redis.constants.js';
import { RedisThrottlerStorage } from './redis-throttler.storage.js';

/**
 * Shared Redis connection, used for: sessions, login lockout, rate limiting and caching.
 * (BullMQ queues open their own connections — see QueueModule.)
 */
@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig, true>): Redis => {
        const redis = config.get('redis', { infer: true });
        const client = new Redis({
          host: redis.host,
          port: redis.port,
          password: redis.password,
          db: redis.db,
          keyPrefix: redis.keyPrefix,
          tls: redis.tls ? {} : undefined,
          maxRetriesPerRequest: 3,
        });
        const logger = new Logger('Redis');
        client.on('error', (error: Error) => logger.error(`Redis error: ${error.message}`));
        return client;
      },
    },
    CacheService,
    RedisThrottlerStorage,
  ],
  exports: [REDIS_CLIENT, CacheService, RedisThrottlerStorage],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@InjectRedis() private readonly redis: Redis) {}

  async onApplicationShutdown(): Promise<void> {
    await this.redis.quit();
  }
}
