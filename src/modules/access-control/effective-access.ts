import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import { AccessControlErrors } from './access-control.errors.js';
import type { Role } from './entities/role.entity.js';
import { ALL_PERMISSIONS, isPermission, type Permission } from './permission-catalog.js';
import { SystemRoles } from './system-roles.js';

/** What a user may do: their role codes and the union of the roles' permissions. */
export interface UserAccess {
  roles: string[];
  permissions: Permission[];
}

type RoleLike = Pick<Role, 'code' | 'permissions'>;

/** The `admin` system role always has every permission (see `system-roles.ts`). */
export function grantsAllPermissions(role: Pick<Role, 'code'>): boolean {
  return role.code === SystemRoles.ADMIN;
}

/** Permissions a role really grants: unknown (removed) codes are dropped. */
export function effectivePermissionsOf(role: RoleLike): Permission[] {
  if (grantsAllPermissions(role)) {
    return [...ALL_PERMISSIONS];
  }
  return role.permissions.filter(isPermission);
}

export function buildUserAccess(roles: readonly RoleLike[]): UserAccess {
  const permissions = new Set<Permission>();
  for (const role of roles) {
    effectivePermissionsOf(role).forEach((permission) => permissions.add(permission));
  }
  return {
    roles: roles.map((role) => role.code).sort(),
    permissions: [...permissions].sort(),
  };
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
