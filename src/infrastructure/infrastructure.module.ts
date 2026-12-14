import { Module } from '@nestjs/common';
import { DatabaseModule } from './database/database.module.js';
import { HttpClientModule } from './http-client/http-client.module.js';
import { QueueModule } from './queue/queue.module.js';
import { RedisModule } from './redis/redis.module.js';
import { StorageModule } from './storage/storage.module.js';

/** Connections to external systems: PostgreSQL, Redis, MinIO, BullMQ, outbound HTTP. */
@Module({
  imports: [DatabaseModule, RedisModule, StorageModule, QueueModule, HttpClientModule],
})
export class InfrastructureModule {}
