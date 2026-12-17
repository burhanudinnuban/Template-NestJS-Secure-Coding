import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  Logger,
  type NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import type { Observable } from 'rxjs';
import { getRequestId } from '#common/http/request.utils.js';
import { DEPRECATION_KEY, type ResolvedDeprecation } from './deprecated.decorator.js';

/** Log each deprecated route at most once per window (no log flooding). */
const LOG_WINDOW_MS = 60_000;
const MAX_TRACKED_ROUTES = 500;

/** Adds the deprecation headers to routes marked with `@Deprecated()` and logs their use. */
@Injectable()
export class DeprecationInterceptor implements NestInterceptor {
  private readonly logger = new Logger('ApiDeprecation');
  private readonly lastLogged = new Map<string, number>();

  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }
    const policy = this.reflector.get<ResolvedDeprecation | undefined>(
      DEPRECATION_KEY,
      context.getHandler(),
    );
    if (!policy) {
      return next.handle();
    }

    const http = context.switchToHttp();
    // Set before the handler runs, so error responses carry the headers too.
    const response = http.getResponse<Response>();
    response.setHeader('Deprecation', policy.deprecation);
    response.setHeader('Sunset', policy.sunset);
    if (policy.link) {
      response.setHeader('Link', policy.link);
    }
    this.logUsage(http.getRequest<Request>(), policy);
    return next.handle();
  }

  private logUsage(request: Request, policy: ResolvedDeprecation): void {
    // Route pattern (`/api/v1/users/:id`), never the concrete URL with ids or query strings.
    const routePath: unknown = (request.route as { path?: unknown } | undefined)?.path;
    const route = `${request.method} ${typeof routePath === 'string' ? routePath : 'unknown'}`;
    const now = Date.now();
    const last = this.lastLogged.get(route);
    if (last !== undefined && now - last < LOG_WINDOW_MS) {
      return;
    }
    if (this.lastLogged.size >= MAX_TRACKED_ROUTES) {
      this.lastLogged.clear();
    }
    this.lastLogged.set(route, now);
    this.logger.warn(
      { route, sunset: policy.sunset, requestId: getRequestId(request) },
      'Deprecated API endpoint called',
    );
  }
}
