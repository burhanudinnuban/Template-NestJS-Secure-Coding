import { SetMetadata } from '@nestjs/common';

export const SKIP_RESPONSE_TRANSFORM_KEY = 'http:skipResponseTransform';

/**
 * Returns the handler result as-is instead of wrapping it in the standard
 * `{ success, data }` envelope. Use for health checks, webhooks or raw streams.
 */
export const SkipResponseTransform = () => SetMetadata(SKIP_RESPONSE_TRANSFORM_KEY, true);
