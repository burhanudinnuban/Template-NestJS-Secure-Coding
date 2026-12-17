import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import { AccessControlErrors } from './access-control.errors.js';
import type { Role } from './entities/role.entity.js';
import {
  ALL_PERMISSIONS,
  isPermission,
  isSuperadminOnly,
  type Permission,
} from './permission-catalog.js';
import { SystemRoles } from './system-roles.js';

/** What a user may do: their role codes and the union of the roles' permissions. */
export interface UserAccess {
  roles: string[];
  permissions: Permission[];
  /** At least one role requires two-factor authentication. */
  mfaRequired: boolean;
  /** MFA is required but not set up yet: `permissions` is empty until the user enrols. */
  mfaEnrollmentRequired: boolean;
}

type RoleLike = Pick<Role, 'code' | 'isSystem' | 'permissions'> &
  Partial<Pick<Role, 'mfaRequired'>>;

/**
 * The `superadmin` system role always has every permission (see `system-roles.ts`).
 * `isSystem` is checked too, so a custom role can never become all-powerful by its code.
 */
export function grantsAllPermissions(role: Pick<Role, 'code' | 'isSystem'>): boolean {
  return role.isSystem && role.code === SystemRoles.SUPERADMIN;
}

/**
 * Permissions a role really grants. For every role except superadmin, unknown (removed) codes
 * AND superadmin-only codes are dropped — defense in depth if one was stored anyway.
 */
export function effectivePermissionsOf(role: RoleLike): Permission[] {
  if (grantsAllPermissions(role)) {
    return [...ALL_PERMISSIONS];
  }
  return role.permissions.filter(
    (code): code is Permission => isPermission(code) && !isSuperadminOnly(code),
  );
}

export function buildUserAccess(roles: readonly RoleLike[]): UserAccess {
  const permissions = new Set<Permission>();
  for (const role of roles) {
    effectivePermissionsOf(role).forEach((permission) => permissions.add(permission));
  }
  return {
    roles: roles.map((role) => role.code).sort(),
    permissions: [...permissions].sort(),
    mfaRequired: roles.some((role) => role.mfaRequired === true),
    mfaEnrollmentRequired: false,
  };
}

/**
 * Withholds EVERY permission while a role requires two-factor authentication that the user
 * has not set up yet. Only `@Authenticated()` routes (profile, MFA enrolment, sign out)
 * remain usable, so the user can enrol but cannot do anything privileged before that.
 *
 * Applied only when resolving a user's own access per request. Privilege-containment checks
 * (`assertWithinOwnPrivileges`) must keep using `buildUserAccess()` — the permissions the
 * roles grant — or a not-yet-enrolled administrator would look powerless and editable.
 */
export function enforceMfaEnrollment(access: UserAccess, mfaEnabled: boolean): UserAccess {
  if (!access.mfaRequired || mfaEnabled) {
    return access;
  }
  return { ...access, permissions: [], mfaEnrollmentRequired: true };
}

/**
 * PRIVILEGE CONTAINMENT — nobody can hand out or touch more power than they have.
 *
 * Throws when `permissions` contains anything the actor does not hold. Used when:
 *  - assigning roles to a user (the roles' permissions),
 *  - editing/deleting a user (the target's current permissions),
 *  - creating/editing/deleting a role (its old and new permissions).
 * This blocks privilege escalation even for custom roles that can manage users or roles.
 */
export function assertWithinOwnPrivileges(
  actor: Pick<AuthenticatedUser, 'permissions'>,
  permissions: Iterable<string>,
): void {
  const held = new Set(actor.permissions);
  for (const permission of permissions) {
    if (!held.has(permission)) {
      throw AccessControlErrors.exceedsOwnPrivileges();
    }
  }
}
