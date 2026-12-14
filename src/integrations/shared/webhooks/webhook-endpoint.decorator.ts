import { applyDecorators, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../../common/decorators/public.decorator.js';

/**
 * Marks a controller method as an inbound webhook endpoint:
 *  - no user session (`@Public`) — the request MUST be verified with `WebhookVerifier`
 *  - 202 Accepted: acknowledge quickly, process asynchronously (queue / event)
 *  - its own rate limit
 */
export const WebhookEndpoint = () =>
  applyDecorators(
    Public(),
    HttpCode(HttpStatus.ACCEPTED),
    Throttle({ default: { limit: 300, ttl: 60_000 } }),
    ApiTags('Webhooks'),
    ApiHeader({ name: 'x-webhook-signature', required: true, description: 'sha256=<hex>' }),
    ApiHeader({ name: 'x-webhook-timestamp', required: true, description: 'UNIX seconds' }),
  );
