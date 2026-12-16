import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NextFunction, Request, Response } from 'express';
import type { AuthenticatedRequest } from '../../common/http/request.utils.js';
import { getRequestId } from '../../common/http/request.utils.js';
import type { AppConfig } from '../../config/configuration.js';
import { SecurityDetectorService } from './alerts/security-detector.service.js';
import { ApiAnalyticsService } from './analytics/api-analytics.service.js';
import { UNMATCHED_ROUTE } from './monitoring.types.js';

const MAX_ROUTE_LENGTH = 200;

/** Set by the exception filter: the stable error code of a failed request. */
export const ERROR_CODE_LOCAL = 'errorCode';

/**
 * Measures every API request and hands the result to the analytics recorder and the warning
 * detector once the response is sent. Registered first (see setup-app.ts), so requests
 * rejected early (CSRF, body too large, IP allow-list...) are seen as well.
 */
@Injectable()
export class RequestTrackingMiddleware {
  private readonly excludedPrefix: string;

  constructor(
    private readonly analytics: ApiAnalyticsService,
    private readonly detector: SecurityDetectorService,
    config: ConfigService<AppConfig, true>,
  ) {
    // Health checks run every few seconds: noise, not traffic.
    this.excludedPrefix = `/${config.get('app.globalPrefix', { infer: true })}/health`;
  }

  readonly handle = (request: Request, response: Response, next: NextFunction): void => {
    if (request.method === 'OPTIONS' || request.path.startsWith(this.excludedPrefix)) {
      next();
      return;
    }
    const started = process.hrtime.bigint();
    response.once('finish', () => {
      const routePath: unknown = (request.route as { path?: unknown } | undefined)?.path;
      const errorCode: unknown = (response.locals as Record<string, unknown>)[ERROR_CODE_LOCAL];
      const record = {
        at: new Date(),
        method: request.method.slice(0, 10),
        // Endpoints are registered with their full path; Nest's 404 handler is a relative
        // catch-all (`*path`) under the global prefix, so anything else counts as unmatched.
        route:
          typeof routePath === 'string' && routePath.startsWith('/')
            ? routePath.slice(0, MAX_ROUTE_LENGTH)
            : UNMATCHED_ROUTE,
        statusCode: response.statusCode,
        durationMs: Number((process.hrtime.bigint() - started) / 1_000_000n),
        userId: (request as AuthenticatedRequest).user?.id ?? null,
        ip: request.ip ?? null,
        requestId: getRequestId(request),
        errorCode: typeof errorCode === 'string' ? errorCode.slice(0, 64) : null,
      };
      this.analytics.track(record);
      this.detector.onRequest(record);
    });
    next();
  };
}
