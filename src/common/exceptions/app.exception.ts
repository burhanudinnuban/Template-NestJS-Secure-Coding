import { HttpException, type HttpStatus } from '@nestjs/common';

export interface AppExceptionOptions {
  /** Stable, machine-readable error code, e.g. `USER_NOT_FOUND`. The frontend may rely on it. */
  code: string;
  status: HttpStatus;
  /** i18n key of the user-facing message, e.g. `users.errors.notFound`. */
  messageKey: string;
  /** Interpolation arguments for the i18n message. Never put secrets here. */
  args?: Record<string, unknown>;
  /** Optional structured details returned to the client. Never put secrets here. */
  details?: unknown;
  /** Original error (kept for logging only, never sent to the client). */
  cause?: unknown;
}

/**
 * Base class for all business errors.
 *
 * Define errors per module in a `<module>.errors.ts` file so they are easy to find:
 *
 * @example
 *   export const UserErrors = {
 *     notFound: () => new AppException({
 *       code: 'USER_NOT_FOUND',
 *       status: HttpStatus.NOT_FOUND,
 *       messageKey: 'users.errors.notFound',
 *     }),
 *   };
 *
 *   throw UserErrors.notFound();
 */
export class AppException extends HttpException {
  readonly code: string;
  readonly messageKey: string;
  readonly args?: Record<string, unknown>;
  readonly details?: unknown;

  constructor(options: AppExceptionOptions) {
    super({ code: options.code, messageKey: options.messageKey }, options.status, {
      cause: options.cause,
    });
    this.code = options.code;
    this.messageKey = options.messageKey;
    this.args = options.args;
    this.details = options.details;
  }
}
