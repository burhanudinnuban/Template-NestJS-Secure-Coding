import { VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { DEFAULT_API_VERSION } from '../common/versioning/api-version.js';
import type { AppConfig } from '../config/configuration.js';
import { RequestTrackingMiddleware } from '../modules/monitoring/request-tracking.middleware.js';

/**
 * HTTP-level hardening, applied in this order:
 *  0. Request tracking (analytics, security warnings) — sees every request
 *  1. Security headers (CSP, HSTS, X-Frame-Options, nosniff, ...)  — built into Nest 12
 *  2. CSRF protection based on Fetch Metadata / Origin             — built into Nest 12
 *  3. CORS allow-list
 *  4. Body size limits
 *  5. Global prefix + URI versioning (/api/v1/...) — see docs/API-VERSIONING.md
 *
 * Used by `main.ts` AND by the e2e tests, so tests run against the real configuration.
 */
export function setupApp(app: NestExpressApplication): void {
  const config = app.get<ConfigService<AppConfig, true>>(ConfigService);
  const appConfig = config.get('app', { infer: true });
  const swaggerEnabled = config.get('swagger.enabled', { infer: true });

  app.useLogger(app.get(Logger));
  app.set('trust proxy', appConfig.trustProxy);

  // First middleware: measures every request (API analytics + security warning detector),
  // including the ones rejected by the middleware below.
  app.use(app.get(RequestTrackingMiddleware).handle);

  app.useSecurityHeaders({
    // A JSON API needs no scripts/styles. The relaxed default policy is only used when
    // the Swagger UI (development only) is enabled.
    contentSecurityPolicy: swaggerEnabled
      ? true
      : {
          useDefaults: false,
          directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
        },
    crossOriginResourcePolicy: { policy: 'same-site' },
  });

  app.enableCsrfProtection({ trustedOrigins: appConfig.corsOrigins });

  app.enableCors({
    origin: appConfig.corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'content-type',
      'authorization',
      'accept-language',
      'x-lang',
      'x-request-id',
      'idempotency-key',
      // Proof-of-work CAPTCHA solution (modules/captcha).
      'x-captcha',
    ],
    // deprecation/sunset/link: API versioning headers (see common/versioning).
    exposedHeaders: [
      'x-request-id',
      'retry-after',
      'content-disposition',
      'deprecation',
      'sunset',
      'link',
    ],
    maxAge: 600,
  });

  // API responses contain user data: never let browsers or proxies cache them.
  // Individual routes may still override it (e.g. file downloads).
  app.use(
    (_req: unknown, res: { setHeader(name: string, value: string): void }, next: () => void) => {
      res.setHeader('Cache-Control', 'no-store');
      next();
    },
  );

  app.useBodyParser('json', { limit: appConfig.bodyLimit });
  app.useBodyParser('urlencoded', { limit: appConfig.bodyLimit, extended: false });

  app.setGlobalPrefix(appConfig.globalPrefix);
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: DEFAULT_API_VERSION });
  app.enableShutdownHooks();
}
