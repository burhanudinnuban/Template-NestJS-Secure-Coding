import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ThrottlerModule } from '@nestjs/throttler';
import { I18nValidationPipe } from 'nestjs-i18n';
import { AllExceptionsFilter } from '../common/filters/all-exceptions.filter.js';
import { ValidationExceptionFilter } from '../common/filters/validation-exception.filter.js';
import { TimeoutInterceptor } from '../common/interceptors/timeout.interceptor.js';
import { TransformResponseInterceptor } from '../common/interceptors/transform-response.interceptor.js';
import { DeprecationInterceptor } from '../common/versioning/deprecation.interceptor.js';
import { SecurityModule } from '../common/security/security.module.js';
import { AppConfigModule } from '../config/app-config.module.js';
import type { AppConfig } from '../config/configuration.js';
import { AppI18nModule } from '../infrastructure/i18n/app-i18n.module.js';
import { AppLoggerModule } from '../infrastructure/logger/app-logger.module.js';
import { RedisThrottlerStorage } from '../infrastructure/redis/redis-throttler.storage.js';

/**
 * Cross-cutting concerns applied to EVERY request:
 * config, logging, i18n, events, rate limiting, validation, error format, response format.
 */
@Module({
  imports: [
    AppConfigModule,
    AppLoggerModule,
    AppI18nModule,
    SecurityModule,
    EventEmitterModule.forRoot({ wildcard: false, maxListeners: 20 }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService, RedisThrottlerStorage],
      useFactory: (config: ConfigService<AppConfig, true>, storage: RedisThrottlerStorage) => {
        const throttle = config.get('throttle', { infer: true });
        return {
          throttlers: [{ name: 'default', ttl: throttle.ttlMs, limit: throttle.limit }],
          storage,
        };
      },
    }),
  ],
  providers: [
    // Validation: only declared DTO properties are accepted (mass-assignment protection).
    {
      provide: APP_PIPE,
      useFactory: () =>
        new I18nValidationPipe({
          whitelist: true,
          forbidNonWhitelisted: true,
          transform: true,
          transformOptions: { enableImplicitConversion: false },
        }),
    },
    // Filters: the catch-all filter MUST be registered first; specific filters after it.
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_FILTER, useClass: ValidationExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: DeprecationInterceptor },
    { provide: APP_INTERCEPTOR, useClass: TimeoutInterceptor },
    { provide: APP_INTERCEPTOR, useClass: TransformResponseInterceptor },
  ],
})
export class CoreModule {}
