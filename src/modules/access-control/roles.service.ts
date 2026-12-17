import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { isDatabaseError, PgErrorCode } from '../../common/database/query.utils.js';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import { AuditAction } from '../audit/audit-action.enum.js';
import { AuditService } from '../audit/audit.service.js';
import { RoleErrors } from './access-control.errors.js';
import { AccessControlEvents } from './access-control.events.js';
import { AccessControlService } from './access-control.service.js';
import type { CreateRoleDto } from './dto/create-role.dto.js';
import type { UpdateRoleDto } from './dto/update-role.dto.js';
import {
  assertWithinOwnPrivileges,
  effectivePermissionsOf,
  grantsAllPermissions,
} from './effective-access.js';
import type { Role } from './entities/role.entity.js';
import { isSuperadminOnly } from './permission-catalog.js';
import { RolesRepository } from './roles.repository.js';
import { SystemRoles } from './system-roles.js';

export interface RoleWithUsage {
  role: Role;
  userCount: number;
}

/**
 * Business rules for roles:
 *  - system roles cannot be deleted; the superadmin role's permissions cannot be edited and
 *    two-factor authentication cannot be switched off for it,
 *  - superadmin-only permissions cannot be given to any role (`SUPERADMIN_ONLY_PERMISSIONS`),
 *  - a role in use cannot be deleted (reassign its users first),
 *  - nobody can create, edit or delete a role with permissions they do not hold
 *    themselves (privilege containment, see `effective-access.ts`).
 */
@Injectable()
export class RolesService {
  constructor(
    private readonly roles: RolesRepository,
    private readonly accessControl: AccessControlService,
    private readonly audit: AuditService,
    private readonly events: EventEmitter2,
  ) {}

  async list(): Promise<RoleWithUsage[]> {
    const [roles, counts] = await Promise.all([
      this.roles.findAll(),
      this.roles.countUsersByRole(),
    ]);
    return roles.map((role) => ({ role, userCount: counts.get(role.id) ?? 0 }));
  }

  async getById(id: string): Promise<Role> {
    const role = await this.roles.findById(id);
    if (!role) {
      throw RoleErrors.notFound();
    }
    return role;
  }

  async getWithUsage(id: string): Promise<RoleWithUsage> {
    const role = await this.getById(id);
    return { role, userCount: await this.roles.countUsers(role.id) };
  }

  /** Roles the actor may assign to users: only roles within the actor's own permissions. */
  listAll(): Promise<Role[]> {
    return this.roles.findAll();
  }

  async listAssignable(actor: AuthenticatedUser): Promise<Role[]> {
    const held = new Set(actor.permissions);
    const roles = await this.roles.findAll();
    return roles.filter((role) =>
      effectivePermissionsOf(role).every((permission) => held.has(permission)),
    );
  }

  /** Loads every given role or fails with ROLE_NOT_FOUND (no silent partial result). */
  async getByIds(ids: readonly string[]): Promise<Role[]> {
    const unique = [...new Set(ids)];
    const roles = await this.roles.findByIds(unique);
    if (roles.length !== unique.length) {
      throw RoleErrors.notFound();
    }
    return roles;
  }

  /** The role given to new users when no role is specified. */
  async getDefaultRole(): Promise<Role> {
    const role = await this.roles.findByCode(SystemRoles.USER);
    if (!role) {
      throw new Error(`System role "${SystemRoles.USER}" is missing — run the migrations`);
    }
    return role;
  }

  async create(dto: CreateRoleDto, actor: AuthenticatedUser, meta: RequestMeta): Promise<Role> {
    assertGrantable(dto.permissions);
    assertWithinOwnPrivileges(actor, dto.permissions);
    if (await this.roles.existsByCode(dto.code)) {
      throw RoleErrors.codeTaken();
    }

    let role: Role;
    try {
      role = await this.roles.save(
        this.roles.create({
          code: dto.code,
          name: dto.name,
          description: dto.description ?? null,
          isSystem: false,
          permissions: [...dto.permissions].sort(),
          mfaRequired: dto.mfaRequired ?? false,
        }),
      );
    } catch (error) {
      // Two requests creating the same code at the same moment.
      if (isDatabaseError(error, PgErrorCode.UNIQUE_VIOLATION)) {
        throw RoleErrors.codeTaken();
      }
      throw error;
    }

    await this.audit.record({
      action: AuditAction.ROLE_CREATED,
      actorId: actor.id,
      target: { type: 'role', id: role.id },
      meta,
      metadata: { code: role.code, permissions: role.permissions, mfaRequired: role.mfaRequired },
    });
    await this.afterChange();
    return role;
  }

  async update(
    id: string,
    dto: UpdateRoleDto,
    actor: AuthenticatedUser,
    meta: RequestMeta,
  ): Promise<Role> {
    const role = await this.getById(id);
    // You cannot edit a role that is more powerful than you are.
    assertWithinOwnPrivileges(actor, effectivePermissionsOf(role));

    const previousPermissions = effectivePermissionsOf(role);
    if (dto.permissions !== undefined) {
      if (grantsAllPermissions(role)) {
        throw RoleErrors.systemRoleLocked();
      }
      assertGrantable(dto.permissions);
      assertWithinOwnPrivileges(actor, dto.permissions);
      role.permissions = [...dto.permissions].sort();
    }
    if (dto.name !== undefined) {
      role.name = dto.name;
    }
    if (dto.description !== undefined) {
      role.description = dto.description === '' ? null : dto.description;
    }
    if (dto.mfaRequired !== undefined) {
      if (!dto.mfaRequired && grantsAllPermissions(role)) {
        throw RoleErrors.mfaLocked();
      }
      role.mfaRequired = dto.mfaRequired;
    }
    const saved = await this.roles.save(role);

    const current = effectivePermissionsOf(saved);
    await this.audit.record({
      action: AuditAction.ROLE_UPDATED,
      actorId: actor.id,
      target: { type: 'role', id: role.id },
      meta,
      metadata: {
        code: role.code,
        changedFields: Object.keys(dto),
        addedPermissions: current.filter((p) => !previousPermissions.includes(p)),
        removedPermissions: previousPermissions.filter((p) => !current.includes(p)),
      },
    });
    await this.afterChange();
    return saved;
  }

  async remove(id: string, actor: AuthenticatedUser, meta: RequestMeta): Promise<void> {
    const role = await this.getById(id);
    if (role.isSystem) {
      throw RoleErrors.systemRoleLocked();
    }
    assertWithinOwnPrivileges(actor, effectivePermissionsOf(role));

    const userCount = await this.roles.countUsers(role.id);
    if (userCount > 0) {
      throw RoleErrors.inUse(userCount);
    }
    try {
      await this.roles.delete(role.id);
    } catch (error) {
      // The role was assigned to someone between the check and the delete (FK RESTRICT).
      if (isDatabaseError(error, PgErrorCode.FOREIGN_KEY_VIOLATION)) {
        throw RoleErrors.inUse(await this.roles.countUsers(role.id));
      }
      throw error;
    }

    await this.audit.record({
      action: AuditAction.ROLE_DELETED,
      actorId: actor.id,
      target: { type: 'role', id: role.id },
      meta,
      metadata: { code: role.code },
    });
    await this.afterChange();
  }

  private async afterChange(): Promise<void> {
    await this.accessControl.invalidateAll();
    await this.events.emitAsync(AccessControlEvents.ROLES_CHANGED);
  }
}

/** Superadmin-only permissions belong to the superadmin role alone — refuse them elsewhere. */
function assertGrantable(permissions: readonly string[]): void {
  const reserved = permissions.filter(isSuperadminOnly);
  if (reserved.length > 0) {
    throw RoleErrors.permissionReserved(reserved);
  }
}
