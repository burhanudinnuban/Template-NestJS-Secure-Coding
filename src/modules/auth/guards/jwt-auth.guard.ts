import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../../../common/decorators/public.decorator.js';
import { CommonErrors } from '../../../common/exceptions/common.errors.js';
import type { AuthenticatedRequest } from '../../../common/http/request.utils.js';
import { AccessControlService } from '../../access-control/access-control.service.js';
import { AuthErrors } from '../auth.errors.js';
import { AuthCookieService } from '../services/auth-cookie.service.js';
import { SessionService } from '../services/session.service.js';
import { TokenService } from '../services/token.service.js';

/**
 * Global authentication guard — every route requires a valid session unless it is
 * marked with `@Public()` (secure by default). It also loads the user's roles and
 * permissions, which `PermissionsGuard` (runs next) checks against the route's policy.
 *
 * Accepted credentials:
 *   1. access-token HttpOnly cookie (`access_token`, or `__Host-access_token` over HTTPS)
 *   2. `Authorization: Bearer <token>` header (API clients, Swagger, tests)
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokenService: TokenService,
    private readonly sessionService: SessionService,
    private readonly authCookies: AuthCookieService,
    private readonly accessControl: AccessControlService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = this.extractToken(request);
    if (!token) {
      throw CommonErrors.unauthorized();
    }

    const payload = await this.tokenService.verifyAccessToken(token);
    if (!payload || !(await this.sessionService.isActive(payload.sid))) {
      throw AuthErrors.sessionExpired();
    }

    // Roles and permissions are resolved per request (cached in Redis), never from the token.
    const access = await this.accessControl.getUserAccess(payload.sub);
    request.user = {
      id: payload.sub,
      sessionId: payload.sid,
      roles: access.roles,
      permissions: access.permissions,
      mfaRequired: access.mfaRequired,
      mfaEnrollmentRequired: access.mfaEnrollmentRequired,
    };
    return true;
  }

  private extractToken(request: AuthenticatedRequest): string | undefined {
    const authorization = request.headers.authorization;
    if (authorization?.startsWith('Bearer ')) {
      return authorization.slice('Bearer '.length).trim() || undefined;
    }
    return this.authCookies.readAccessToken(request);
  }
}
