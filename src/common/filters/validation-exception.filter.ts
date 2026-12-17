import { Catch, HttpStatus, type ValidationError } from '@nestjs/common';
import type { Request } from 'express';
import { I18nContext, I18nValidationException, I18nValidationExceptionFilter } from 'nestjs-i18n';
import { getRequestId, getSafePath } from '#common/http/request.utils.js';
import type {
  ApiErrorResponse,
  FieldValidationError,
} from '#common/interfaces/api-response.interface.js';

/**
 * Formats DTO validation errors (from `I18nValidationPipe`) into the standard
 * error envelope, with messages translated to the request language:
 *
 *   { success: false, error: { code: 'VALIDATION_FAILED', message, details: [{ field, messages }] } }
 */
@Catch(I18nValidationException)
export class ValidationExceptionFilter extends I18nValidationExceptionFilter {
  constructor() {
    super({
      errorHttpStatusCode: HttpStatus.BAD_REQUEST,
      errorFormatter: (errors) => flattenValidationErrors(translateWhitelistErrors(errors)),
      responseBodyFormatter: (host, _exception, formattedErrors) => {
        const request = host.switchToHttp().getRequest<Request>();
        const message: unknown = I18nContext.current(host)?.t('common.errors.validationFailed');
        const body: ApiErrorResponse = {
          success: false,
          error: {
            code: 'VALIDATION_FAILED',
            message: typeof message === 'string' ? message : 'Validation failed',
            details: formattedErrors,
          },
          requestId: getRequestId(request),
          timestamp: new Date().toISOString(),
          path: getSafePath(request),
        };
        return { ...body };
      },
    });
  }
}

/**
 * Properties that are not declared in the DTO are rejected by `forbidNonWhitelisted`.
 * class-validator generates that message itself (not translatable), so translate it here.
 */
function translateWhitelistErrors(errors: ValidationError[]): ValidationError[] {
  const i18n = I18nContext.current();
  return errors.map((error) => {
    const constraints = error.constraints;
    if (i18n && constraints?.whitelistValidation) {
      const message: unknown = i18n.t('validation.whitelistValidation', {
        args: { property: error.property },
      });
      constraints.whitelistValidation =
        typeof message === 'string' ? message : constraints.whitelistValidation;
    }
    error.children = translateWhitelistErrors(error.children ?? []);
    return error;
  });
}

/** Turns nested class-validator errors into a flat list: `address.city` -> messages. */
export function flattenValidationErrors(
  errors: ValidationError[],
  parentPath = '',
): FieldValidationError[] {
  return errors.flatMap((error) => {
    const field = parentPath ? `${parentPath}.${error.property}` : error.property;
    const own: FieldValidationError[] = error.constraints
      ? [{ field, messages: Object.values(error.constraints) }]
      : [];
    return [...own, ...flattenValidationErrors(error.children ?? [], field)];
  });
}
