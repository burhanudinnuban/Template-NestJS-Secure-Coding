import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { map, type Observable } from 'rxjs';
import { SKIP_RESPONSE_TRANSFORM_KEY } from '#common/decorators/skip-response-transform.decorator.js';
import { PaginatedResult } from '#common/dto/paginated-result.js';
import { getRequestId } from '#common/http/request.utils.js';
import type { ApiSuccessResponse } from '#common/interfaces/api-response.interface.js';

/**
 * Wraps every successful response in the standard envelope:
 *   { success: true, data, meta?, requestId }
 *
 * Controllers simply return the data (or a `PaginatedResult`).
 */
@Injectable()
export class TransformResponseInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const skip = this.reflector.getAllAndOverride<boolean>(SKIP_RESPONSE_TRANSFORM_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skip || context.getType() !== 'http') {
      return next.handle();
    }

    const requestId = getRequestId(context.switchToHttp().getRequest<Request>());

    return next.handle().pipe(
      map((data: unknown) => {
        if (data instanceof StreamableFile) {
          return data;
        }
        if (data instanceof PaginatedResult) {
          const body: ApiSuccessResponse<unknown[]> = {
            success: true,
            data: data.items,
            meta: data.meta,
            requestId,
          };
          return body;
        }
        const body: ApiSuccessResponse<unknown> = { success: true, data: data ?? null, requestId };
        return body;
      }),
    );
  }
}
