import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../common/exceptions/app.exception.js';

/** Deliberately vague messages: never tell the sender which check failed. */
export const WebhookErrors = {
  notConfigured: () =>
    new AppException({
      code: 'WEBHOOK_NOT_CONFIGURED',
      status: HttpStatus.SERVICE_UNAVAILABLE,
      messageKey: 'integrations.errors.webhookNotConfigured',
    }),
  unauthorized: () =>
    new AppException({
      code: 'WEBHOOK_UNAUTHORIZED',
      status: HttpStatus.UNAUTHORIZED,
      messageKey: 'integrations.errors.webhookUnauthorized',
    }),
  replayed: () =>
    new AppException({
      code: 'WEBHOOK_REPLAYED',
      status: HttpStatus.CONFLICT,
      messageKey: 'integrations.errors.webhookReplayed',
    }),
  invalidPayload: () =>
    new AppException({
      code: 'WEBHOOK_INVALID_PAYLOAD',
      status: HttpStatus.BAD_REQUEST,
      messageKey: 'integrations.errors.webhookInvalidPayload',
    }),
};
