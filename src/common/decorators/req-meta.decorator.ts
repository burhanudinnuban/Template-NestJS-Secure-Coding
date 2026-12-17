import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { getRequestMeta } from '#common/http/request.utils.js';
import type { RequestMeta } from '#common/interfaces/request-meta.interface.js';

/**
 * Injects `{ ip, userAgent, requestId }` — used for audit logging.
 *
 * @example
 *   login(@Body() dto: LoginDto, @ReqMeta() meta: RequestMeta) {}
 */
export const ReqMeta = createParamDecorator(
  (_data: unknown, context: ExecutionContext): RequestMeta =>
    getRequestMeta(context.switchToHttp().getRequest<Request>()),
);
