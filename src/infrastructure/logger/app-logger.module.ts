import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import type { AppConfig } from '../../config/configuration.js';

/** Only accept well-formed incoming request ids (prevents log injection). */
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * Anything matching these paths is replaced by "[REDACTED]" before being written.
 * Add new sensitive field names here — logs must never contain secrets or passwords.
 */
const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  '*.password',
  '*.currentPassword',
  '*.newPassword',
  '*.passwordHash',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.secret',
];

/**
 * Human-readable logs in development — only if `pino-pretty` (a dev dependency) is installed.
 * The production image does not contain it, so it always logs JSON there, even if
 * NODE_ENV=development is passed by mistake.
 */
function prettyTransportIfAvailable(isDevelopment: boolean) {
  if (!isDevelopment) {
    return undefined;
  }
  try {
    createRequire(import.meta.url).resolve('pino-pretty');
    return { target: 'pino-pretty', options: { singleLine: true, colorize: true } };
  } catch {
    return undefined;
  }
}

/**
 * Structured JSON logging (pino). Every log line carries the request id, which is
 * also returned to the client in the `x-request-id` header for support/tracing.
 */
@Module({
  imports: [
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig, true>) => {
        const app = config.get('app', { infer: true });
        return {
          pinoHttp: {
            level: app.logLevel,
            genReqId: (req: IncomingMessage, res: ServerResponse) => {
              const incoming = req.headers['x-request-id'];
              const id =
                typeof incoming === 'string' && REQUEST_ID_PATTERN.test(incoming)
                  ? incoming
                  : randomUUID();
              res.setHeader('x-request-id', id);
              return id;
            },
            redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
            // Log only what is needed. Query strings and headers may contain secrets/PII.
            serializers: {
              req: (req: { id?: unknown; method?: string; url?: string }) => ({
                id: req.id,
                method: req.method,
                path: req.url?.split('?')[0],
              }),
              res: (res: { statusCode?: number }) => ({ statusCode: res.statusCode }),
            },
            customLogLevel: (_req: IncomingMessage, res: ServerResponse, error?: Error) => {
              if (error || res.statusCode >= 500) {
                return 'error';
              }
              return res.statusCode >= 400 ? 'warn' : 'info';
            },
            autoLogging: {
              ignore: (req: IncomingMessage) => req.url?.includes('/health') ?? false,
            },
            transport: prettyTransportIfAvailable(app.isDevelopment),
          },
        };
      },
    }),
  ],
})
export class AppLoggerModule {}
