import { SetMetadata } from '@nestjs/common';
import type { Permission } from '../permission-catalog.js';

export const ACCESS_POLICY_KEY = 'auth:access-policy';

export type AccessPolicy =
  | { type: 'authenticated' }
  | { type: 'permissions'; mode: 'all' | 'any'; permissions: readonly Permission[] };

/*
 * DENY BY DEFAULT: every route must declare who may call it, with exactly one of
 *   @Public()                      -> anyone, no session      (src/common/decorators)
 *   @Authenticated()               -> any signed-in user
 *   @RequirePermissions(...)       -> signed-in user with ALL listed permissions
 *   @RequireAnyPermission(...)     -> signed-in user with AT LEAST ONE of them
 * A route without a policy is rejected with 403 (and logged), so a forgotten decorator
 * can never expose an endpoint.
 *
 * A decorator on a method overrides the one on its controller class.
 */

/** Any signed-in user may call the route (e.g. own profile, own sessions). */
export const Authenticated = () =>
  SetMetadata(ACCESS_POLICY_KEY, { type: 'authenticated' } satisfies AccessPolicy);

/**
 * The user needs EVERY listed permission.
 *
 * @example
 *   @RequirePermissions(UserPermissions.UPDATE)
 *   @Patch(':id')
 *   update() {}
 */
export const RequirePermissions = (...permissions: [Permission, ...Permission[]]) =>
  SetMetadata(ACCESS_POLICY_KEY, {
    type: 'permissions',
    mode: 'all',
    permissions,
  } satisfies AccessPolicy);

/** The user needs AT LEAST ONE of the listed permissions. */
export const RequireAnyPermission = (...permissions: [Permission, ...Permission[]]) =>
  SetMetadata(ACCESS_POLICY_KEY, {
    type: 'permissions',
    mode: 'any',
    permissions,
  } satisfies AccessPolicy);
