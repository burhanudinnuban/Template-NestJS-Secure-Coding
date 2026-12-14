import { SetMetadata } from '@nestjs/common';

export const REQUEST_TIMEOUT_KEY = 'http:requestTimeoutMs';

/**
 * Overrides the global request timeout (APP_REQUEST_TIMEOUT_MS) for one route,
 * e.g. for file uploads or slow third-party calls.
 */
export const RequestTimeout = (milliseconds: number) =>
  SetMetadata(REQUEST_TIMEOUT_KEY, milliseconds);
