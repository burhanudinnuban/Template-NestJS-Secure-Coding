import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { CommonErrors } from '#common/exceptions/common.errors.js';
import type { AuthenticatedRequest } from '#common/http/request.utils.js';
import type { AuthenticatedUser } from '#common/interfaces/authenticated-user.interface.js';

/**
 * Injects the authenticated user into a route handler.
 * Throws 401 if used on a route where no user is authenticated.
 *
 * @example
 *   @Get('me')
 *   me(@CurrentUser() user: AuthenticatedUser) {}
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user) {
      throw CommonErrors.unauthorized();
    }
    return request.user;
  },
);
