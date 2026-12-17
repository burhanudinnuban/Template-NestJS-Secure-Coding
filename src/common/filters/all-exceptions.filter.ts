import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpAdapterHost } from '@nestjs/core';
import { ThrottlerException } from '@nestjs/throttler';
import type { Request } from 'express';
import { I18nContext, I18nService } from 'nestjs-i18n';
import { QueryFailedError } from 'typeorm';
import type { AppConfig } from '#config/configuration.js';
import { HttpClientError } from '#infrastructure/http-client/http-client.types.js';
import { AppException } from '#common/exceptions/app.exception.js';
import { describeHttpStatus, INTERNAL_ERROR } from '#common/exceptions/common.errors.js';
import { getRequestId, getSafePath } from '#common/http/request.utils.js';
import type { ApiErrorResponse } from '#common/interfaces/api-response.interface.js';

interface ResolvedError {
  status: number;
  code: string;
  messageKey: string;
  args?: Record<string, unknown>;
  details?: unknown;
}

const PG_UNIQUE_VIOLATION = '23505';
const SERVER_ERROR_STATUS = 500;

/**
 * Global "catch everything" filter.
 *
 * Security rules enforced here:
 *  - Internal error details (stack traces, SQL, driver messages) are NEVER sent
 *    to the client in production. Clients only get a stable `code` + translated message.
 *  - 5xx errors are logged with the request id so they can be correlated.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    private readonly i18n: I18nService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response: unknown = http.getResponse();
    const resolved = this.resolve(exception);
    const requestId = getRequestId(request);

    if (resolved.status >= SERVER_ERROR_STATUS) {
      this.logger.error({ err: exception, requestId }, 'Unhandled exception');
    }

    const body: ApiErrorResponse = {
      success: false,
      error: {
        code: resolved.code,
        message: this.translate(resolved, host),
        ...(resolved.details !== undefined ? { details: resolved.details } : {}),
      },
      requestId,
      timestamp: new Date().toISOString(),
      path: getSafePath(request),
    };

    const { isDevelopment } = this.config.get('app', { infer: true });
    if (isDevelopment && resolved.status >= SERVER_ERROR_STATUS && exception instanceof Error) {
      body.debug = { name: exception.name, message: exception.message, stack: exception.stack };
    }

    // For the request tracker (analytics, security warnings): e.g. IP_NOT_ALLOWED vs. FORBIDDEN.
    if (typeof response === 'object' && response !== null && 'locals' in response) {
      (response.locals as Record<string, unknown>).errorCode = resolved.code;
    }
    this.adapterHost.httpAdapter.reply(response, body, resolved.status);
  }

  private resolve(exception: unknown): ResolvedError {
    if (exception instanceof AppException) {
      return {
        status: exception.getStatus(),
        code: exception.code,
        messageKey: exception.messageKey,
        args: exception.args,
        details: exception.details,
      };
    }

    // A third party failed (timeout, 5xx, circuit open, invalid response): tell the client
    // to retry later without revealing which system or why. Details go to the log only.
    if (exception instanceof HttpClientError) {
      return {
        status: HttpStatus.SERVICE_UNAVAILABLE,
        code: 'INTEGRATION_UNAVAILABLE',
        messageKey: 'integrations.errors.unavailable',
      };
    }

    if (exception instanceof ThrottlerException) {
      return { status: HttpStatus.TOO_MANY_REQUESTS, ...describeHttpStatus(429) };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      return { status, ...describeHttpStatus(status) };
    }

    // Defense in depth: unique constraint violations become 409 instead of 500.
    if (exception instanceof QueryFailedError && getDriverCode(exception) === PG_UNIQUE_VIOLATION) {
      return { status: HttpStatus.CONFLICT, ...describeHttpStatus(HttpStatus.CONFLICT) };
    }

    // Errors from Express middleware (e.g. body-parser: malformed JSON, body too large).
    const middlewareStatus = getClientErrorStatus(exception);
    if (middlewareStatus) {
      return { status: middlewareStatus, ...describeHttpStatus(middlewareStatus) };
    }

    return { status: HttpStatus.INTERNAL_SERVER_ERROR, ...INTERNAL_ERROR };
  }

  private translate(error: ResolvedError, host: ArgumentsHost): string {
    const lang =
      I18nContext.current(host)?.lang ?? this.config.get('app.defaultLanguage', { infer: true });
    const message: unknown = this.i18n.translate(error.messageKey, { lang, args: error.args });
    return typeof message === 'string' ? message : error.messageKey;
  }
}

function getDriverCode(error: { driverError: unknown }): string | undefined {
  const { driverError } = error;
  if (typeof driverError === 'object' && driverError !== null && 'code' in driverError) {
    return String(driverError.code);
  }
  return undefined;
}

function getClientErrorStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const status = 'status' in error ? error.status : undefined;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    return status;
  }
  return undefined;
}
