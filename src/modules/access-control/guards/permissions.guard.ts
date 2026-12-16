import { type CanActivate, type ExecutionContext, Injectable, Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../../../common/decorators/public.decorator.js';
import { CommonErrors } from '../../../common/exceptions/common.errors.js';
import type { AuthenticatedRequest } from '../../../common/http/request.utils.js';
import { ACCESS_POLICY_KEY, type AccessPolicy } from '../decorators/access-policy.decorator.js';

/**
 * Global authorization guard (runs AFTER `JwtAuthGuard`, which loaded the user's
 * permissions). Enforces the access policy declared on each route — see
 * `access-policy.decorator.ts`. Routes without a policy are DENIED.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  private readonly logger = new Logger(PermissionsGuard.name);

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) {
      return true;
    }

    const policy = this.reflector.getAllAndOverride<AccessPolicy | undefined>(
      ACCESS_POLICY_KEY,
      targets,
    );
    if (!policy) {
      this.logger.error(
        `${context.getClass().name}.${context.getHandler().name} has no access policy — ` +
          'add @Public(), @Authenticated(), @RequirePermissions() or @RequireAnyPermission()',
      );
      throw CommonErrors.forbidden();
    }

    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!user) {
      throw CommonErrors.unauthorized();
    }
    if (policy.type === 'authenticated') {
      return true;
    }

    const held = new Set(user.permissions);
    const granted =
      policy.mode === 'all'
        ? policy.permissions.every((permission) => held.has(permission))
        : policy.permissions.some((permission) => held.has(permission));
    if (!granted) {
      throw CommonErrors.forbidden();
    }
    return true;
  }
}
