import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../decorators/roles.decorator.js';
import type { Role } from '../enums/role.enum.js';
import { CommonErrors } from '../exceptions/common.errors.js';
import type { AuthenticatedRequest } from '../http/request.utils.js';

/**
 * Global guard (runs AFTER `JwtAuthGuard`). Checks `@Roles(...)` metadata.
 * Routes without `@Roles` are available to every authenticated user.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!user) {
      throw CommonErrors.unauthorized();
    }
    if (!requiredRoles.includes(user.role)) {
      throw CommonErrors.forbidden();
    }
    return true;
  }
}
