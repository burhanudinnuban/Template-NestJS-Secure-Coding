import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../config/configuration.js';

/**
 * Background jobs (BullMQ on Redis). Use queues for anything slow or unreliable —
 * e-mails, third-party API calls, report generation — so HTTP requests stay fast and
 * failed jobs are retried automatically.
 *
 * Register a queue in your module with `BullModule.registerQueue({ name: 'my-queue' })`
 * and process it with a class decorated by `@Processor('my-queue')`.
 */
@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig, true>) => {
        const redis = config.get('redis', { infer: true });
        return {
          connection: {
            host: redis.host,
            port: redis.port,
            password: redis.password,
            db: redis.db,
            tls: redis.tls ? {} : undefined,
            // Required by BullMQ workers.
            maxRetriesPerRequest: null,
          },
          prefix: `${redis.keyPrefix}bull`,
          defaultJobOptions: {
            attempts: 3,
            backoff: { type: 'exponential', delay: 2_000 },
            removeOnComplete: 1_000,
            removeOnFail: 5_000,
          },
        };
      },
    }),
  ],
})
export class QueueModule {}
