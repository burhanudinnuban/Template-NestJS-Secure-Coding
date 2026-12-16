import { HttpStatus } from '@nestjs/common';
import { AppException } from './app.exception.js';

export interface ErrorDescriptor {
  code: string;
  messageKey: string;
}

const BAD_REQUEST: ErrorDescriptor = {
  code: 'BAD_REQUEST',
  messageKey: 'common.errors.badRequest',
};

const ERRORS_BY_STATUS: Partial<Record<number, ErrorDescriptor>> = {
  [HttpStatus.BAD_REQUEST]: BAD_REQUEST,
  [HttpStatus.UNAUTHORIZED]: { code: 'UNAUTHORIZED', messageKey: 'common.errors.unauthorized' },
  [HttpStatus.FORBIDDEN]: { code: 'FORBIDDEN', messageKey: 'common.errors.forbidden' },
  [HttpStatus.NOT_FOUND]: { code: 'NOT_FOUND', messageKey: 'common.errors.notFound' },
  [HttpStatus.METHOD_NOT_ALLOWED]: {
    code: 'METHOD_NOT_ALLOWED',
    messageKey: 'common.errors.methodNotAllowed',
  },
  [HttpStatus.REQUEST_TIMEOUT]: { code: 'REQUEST_TIMEOUT', messageKey: 'common.errors.timeout' },
  [HttpStatus.CONFLICT]: { code: 'CONFLICT', messageKey: 'common.errors.conflict' },
  [HttpStatus.PAYLOAD_TOO_LARGE]: {
    code: 'PAYLOAD_TOO_LARGE',
    messageKey: 'common.errors.payloadTooLarge',
  },
  [HttpStatus.UNSUPPORTED_MEDIA_TYPE]: {
    code: 'UNSUPPORTED_MEDIA_TYPE',
    messageKey: 'common.errors.unsupportedMediaType',
  },
  [HttpStatus.UNPROCESSABLE_ENTITY]: {
    code: 'UNPROCESSABLE_ENTITY',
    messageKey: 'common.errors.badRequest',
  },
  [HttpStatus.TOO_MANY_REQUESTS]: {
    code: 'TOO_MANY_REQUESTS',
    messageKey: 'common.errors.tooManyRequests',
  },
  [HttpStatus.SERVICE_UNAVAILABLE]: {
    code: 'SERVICE_UNAVAILABLE',
    messageKey: 'common.errors.serviceUnavailable',
  },
};

export const INTERNAL_ERROR: ErrorDescriptor = {
  code: 'INTERNAL_ERROR',
  messageKey: 'common.errors.internal',
};

/** Maps any HTTP status to a generic, safe error code + message key. */
export function describeHttpStatus(status: number): ErrorDescriptor {
  const known = ERRORS_BY_STATUS[status];
  if (known) {
    return known;
  }
  return status >= 500 ? INTERNAL_ERROR : BAD_REQUEST;
}

/** Errors shared by every module. */
export const CommonErrors = {
  unauthorized: () =>
    new AppException({
      code: 'UNAUTHORIZED',
      status: HttpStatus.UNAUTHORIZED,
      messageKey: 'common.errors.unauthorized',
    }),
  forbidden: () =>
    new AppException({
      code: 'FORBIDDEN',
      status: HttpStatus.FORBIDDEN,
      messageKey: 'common.errors.forbidden',
    }),
};
