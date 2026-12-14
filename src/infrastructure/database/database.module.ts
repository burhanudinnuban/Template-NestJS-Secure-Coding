import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { AppConfig } from '../../config/configuration.js';
import { buildTypeOrmOptions } from './typeorm.options.js';

/**
 * PostgreSQL connection (TypeORM).
 * Entities are registered by each feature module via `TypeOrmModule.forFeature([...])`
 * and picked up automatically (`autoLoadEntities`).
 */
@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig, true>) => ({
        ...buildTypeOrmOptions(config.get('database', { infer: true })),
        autoLoadEntities: true,
      }),
    }),
  ],
})
export class DatabaseModule {}
