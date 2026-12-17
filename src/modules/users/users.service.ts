import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { isDatabaseError, normalizeEmail, PgErrorCode } from '#common/database/query.utils.js';
import { PaginatedResult } from '#common/dto/paginated-result.js';
import type { AuthenticatedUser } from '#common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '#common/interfaces/request-meta.interface.js';
import { PasswordHasher } from '#common/security/password-hasher.service.js';
import { AccessControlService } from '#modules/access-control/access-control.service.js';
import {
  assertWithinOwnPrivileges,
  buildUserAccess,
} from '#modules/access-control/effective-access.js';
import type { Role } from '#modules/access-control/entities/role.entity.js';
import { RolesService } from '#modules/access-control/roles.service.js';
import { AuditAction } from '#modules/audit/audit-action.enum.js';
import { AuditService } from '#modules/audit/audit.service.js';
import type { CreateUserDto } from './dto/create-user.dto.js';
import type { QueryUsersDto } from './dto/query-users.dto.js';
import type { UpdateProfileDto } from './dto/update-profile.dto.js';
import type { UpdateUserDto } from './dto/update-user.dto.js';
import type { User } from './entities/user.entity.js';
import { UserAccessChangedEvent, UserCreatedEvent, UserEvents } from './events/user.events.js';
import { UserErrors } from './users.errors.js';
import { UsersRepository } from './users.repository.js';

const roleCodes = (roles: readonly Role[]) => roles.map((role) => role.code).sort();

@Injectable()
export class UsersService {
  constructor(
    private readonly users: UsersRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly roles: RolesService,
    private readonly accessControl: AccessControlService,
    private readonly audit: AuditService,
    private readonly events: EventEmitter2,
  ) {}

  async list(query: QueryUsersDto): Promise<PaginatedResult<User>> {
    const [items, total] = await this.users.findPaginated(query);
    return PaginatedResult.of(items, total, query.page, query.limit);
  }

  async getById(id: string): Promise<User> {
    const user = await this.users.findById(id);
    if (!user) {
      throw UserErrors.notFound();
    }
    return user;
  }

  async create(dto: CreateUserDto, actor: AuthenticatedUser, meta: RequestMeta): Promise<User> {
    const email = normalizeEmail(dto.email);
    const roles = dto.roleIds
      ? await this.roles.getByIds(dto.roleIds)
      : [await this.roles.getDefaultRole()];
    // You can only give a new user permissions you hold yourself.
    assertWithinOwnPrivileges(actor, buildUserAccess(roles).permissions);

    if (await this.users.existsByEmail(email)) {
      throw UserErrors.emailTaken();
    }

    let user: User;
    try {
      user = await this.users.save(
        this.users.create({
          email,
          fullName: dto.fullName,
          passwordHash: await this.passwordHasher.hash(dto.password),
          roles,
          preferredLanguage: dto.preferredLanguage ?? 'id',
        }),
      );
    } catch (error) {
      if (isDatabaseError(error, PgErrorCode.UNIQUE_VIOLATION)) {
        throw UserErrors.emailTaken();
      }
      throw error;
    }

    await this.audit.record({
      action: AuditAction.USER_CREATED,
      actorId: actor.id,
      target: { type: 'user', id: user.id },
      meta,
      metadata: { roles: roleCodes(roles) },
    });
    await this.events.emitAsync(
      UserEvents.CREATED,
      new UserCreatedEvent(user.id, user.email, user.fullName, user.preferredLanguage),
    );
    return user;
  }

  async update(
    id: string,
    dto: UpdateUserDto,
    actor: AuthenticatedUser,
    meta: RequestMeta,
  ): Promise<User> {
    const user = await this.getById(id);
    const previousRoles = roleCodes(user.roles);
    const newRoles = dto.roleIds ? await this.roles.getByIds(dto.roleIds) : null;
    const rolesChanged = newRoles !== null && roleCodes(newRoles).join() !== previousRoles.join();
    const deactivated = dto.isActive === false && user.isActive;

    // Prevent an admin from locking themselves out or changing their own privileges.
    if (user.id === actor.id && (rolesChanged || deactivated)) {
      throw UserErrors.cannotChangeOwnAccess();
    }
    // Users with more power than the actor are off limits (e.g. a user manager vs. an admin).
    if (user.id !== actor.id) {
      assertWithinOwnPrivileges(actor, buildUserAccess(user.roles).permissions);
    }
    if (newRoles && rolesChanged) {
      assertWithinOwnPrivileges(actor, buildUserAccess(newRoles).permissions);
      user.roles = newRoles;
    }

    // Explicit field assignment (no `Object.assign(user, dto)`) = no mass assignment.
    if (dto.fullName !== undefined) {
      user.fullName = dto.fullName;
    }
    if (dto.isActive !== undefined) {
      user.isActive = dto.isActive;
    }
    if (dto.preferredLanguage !== undefined) {
      user.preferredLanguage = dto.preferredLanguage;
    }
    const saved = await this.users.save(user);

    const currentRoles = roleCodes(saved.roles);
    await this.audit.record({
      action: AuditAction.USER_UPDATED,
      actorId: actor.id,
      target: { type: 'user', id: user.id },
      meta,
      metadata: {
        changedFields: Object.keys(dto),
        ...(rolesChanged && {
          addedRoles: currentRoles.filter((code) => !previousRoles.includes(code)),
          removedRoles: previousRoles.filter((code) => !currentRoles.includes(code)),
        }),
      },
    });
    if (rolesChanged) {
      // New permissions apply on the user's next request — no re-login needed.
      await this.accessControl.invalidateAll();
    }
    if (deactivated) {
      await this.events.emitAsync(
        UserEvents.ACCESS_CHANGED,
        new UserAccessChangedEvent(user.id, 'deactivated'),
      );
    }
    return saved;
  }

  async remove(id: string, actor: AuthenticatedUser, meta: RequestMeta): Promise<void> {
    if (id === actor.id) {
      throw UserErrors.cannotChangeOwnAccess();
    }
    const user = await this.getById(id);
    assertWithinOwnPrivileges(actor, buildUserAccess(user.roles).permissions);

    // Unassign the roles first, so deleted accounts never block the deletion of a role.
    user.roles = [];
    await this.users.save(user);
    await this.users.softDelete(id);

    await this.audit.record({
      action: AuditAction.USER_DELETED,
      actorId: actor.id,
      target: { type: 'user', id },
      meta,
    });
    await this.accessControl.invalidateAll();
    await this.events.emitAsync(
      UserEvents.ACCESS_CHANGED,
      new UserAccessChangedEvent(id, 'deleted'),
    );
  }

  /**
   * Turns off a user's two-factor authentication (lost phone + lost recovery codes). The
   * user signs in with the password only and, if a role requires MFA, has to enrol again
   * before getting any permission. Every session of the user is revoked.
   */
  async resetMfa(id: string, actor: AuthenticatedUser, meta: RequestMeta): Promise<void> {
    // Own MFA is managed on the profile page (needs the password and a code).
    if (id === actor.id) {
      throw UserErrors.cannotResetOwnMfa();
    }
    const user = await this.getById(id);
    assertWithinOwnPrivileges(actor, buildUserAccess(user.roles).permissions);
    if (user.mfaEnabledAt === null) {
      throw UserErrors.mfaNotEnabled();
    }

    await this.users.disableMfa(id);
    await this.audit.record({
      action: AuditAction.USER_MFA_RESET,
      actorId: actor.id,
      target: { type: 'user', id },
      meta,
    });
    // The enrolment gate depends on MFA state: drop cached permissions.
    await this.accessControl.invalidateAll();
    await this.events.emitAsync(
      UserEvents.ACCESS_CHANGED,
      new UserAccessChangedEvent(id, 'mfa-reset'),
    );
  }

  /** Self-service profile update (`PATCH /auth/me`). Never touches roles or status. */
  async updateProfile(userId: string, dto: UpdateProfileDto, meta: RequestMeta): Promise<User> {
    const user = await this.getById(userId);
    if (dto.fullName !== undefined) {
      user.fullName = dto.fullName;
    }
    if (dto.preferredLanguage !== undefined) {
      user.preferredLanguage = dto.preferredLanguage;
    }
    const saved = await this.users.save(user);
    await this.audit.record({
      action: AuditAction.AUTH_PROFILE_UPDATED,
      actorId: userId,
      target: { type: 'user', id: userId },
      meta,
      metadata: { changedFields: Object.keys(dto) },
    });
    return saved;
  }

  // ---------- Used by the auth module ----------

  findByEmail(email: string): Promise<User | null> {
    return this.users.findByEmail(normalizeEmail(email));
  }

  findByEmailWithPassword(email: string): Promise<User | null> {
    return this.users.findByEmailWithPassword(normalizeEmail(email));
  }

  findByIdWithPassword(id: string): Promise<User | null> {
    return this.users.findByIdWithPassword(id);
  }

  findById(id: string): Promise<User | null> {
    return this.users.findById(id);
  }

  markLoggedIn(id: string): Promise<void> {
    return this.users.updateLastLoginAt(id, new Date());
  }

  updatePasswordHash(id: string, passwordHash: string): Promise<void> {
    return this.users.updatePasswordHash(id, passwordHash);
  }

  findMfaState(id: string): ReturnType<UsersRepository['findMfaState']> {
    return this.users.findMfaState(id);
  }

  enableMfa(
    id: string,
    encryptedSecret: string,
    usedStep: number,
    codeHashes: string[],
  ): Promise<boolean> {
    return this.users.enableMfa(id, encryptedSecret, usedStep, codeHashes);
  }

  disableMfa(id: string): Promise<void> {
    return this.users.disableMfa(id);
  }

  claimMfaStep(id: string, step: number): Promise<boolean> {
    return this.users.claimMfaStep(id, step);
  }

  consumeRecoveryCode(id: string, codeHash: string): Promise<boolean> {
    return this.users.consumeRecoveryCode(id, codeHash);
  }

  countRecoveryCodes(id: string): Promise<number> {
    return this.users.countRecoveryCodes(id);
  }

  replaceRecoveryCodes(id: string, codeHashes: string[]): Promise<void> {
    return this.users.replaceRecoveryCodes(id, codeHashes);
  }
}
