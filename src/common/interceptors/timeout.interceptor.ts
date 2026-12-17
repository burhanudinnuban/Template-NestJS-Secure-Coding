import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
  RequestTimeoutException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { type Observable, throwError, timeout } from 'rxjs';
import type { AppConfig } from '#config/configuration.js';
import { REQUEST_TIMEOUT_KEY } from '#common/decorators/request-timeout.decorator.js';

/**
 * Aborts requests that take longer than APP_REQUEST_TIMEOUT_MS (or `@RequestTimeout(ms)`).
 * Prevents slow requests from exhausting server resources.
 */
@Injectable()
export class TimeoutInterceptor implements NestInterceptor {
  private readonly defaultTimeoutMs: number;

  constructor(
    private readonly reflector: Reflector,
    config: ConfigService<AppConfig, true>,
  ) {
    this.defaultTimeoutMs = config.get('app.requestTimeoutMs', { infer: true });
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const routeTimeout = this.reflector.getAllAndOverride<number | undefined>(REQUEST_TIMEOUT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    return next.handle().pipe(
      timeout({
        first: routeTimeout ?? this.defaultTimeoutMs,
        with: () => throwError(() => new RequestTimeoutException()),
      }),
    );
  }
}
