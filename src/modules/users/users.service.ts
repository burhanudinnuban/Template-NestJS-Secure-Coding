import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { normalizeEmail } from '../../common/database/query.utils.js';
import { PaginatedResult } from '../../common/dto/paginated-result.js';
import { Role } from '../../common/enums/role.enum.js';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import { PasswordHasher } from '../../common/security/password-hasher.service.js';
import { AuditAction } from '../audit/audit-action.enum.js';
import { AuditService } from '../audit/audit.service.js';
import type { CreateUserDto } from './dto/create-user.dto.js';
import type { QueryUsersDto } from './dto/query-users.dto.js';
import type { UpdateUserDto } from './dto/update-user.dto.js';
import type { User } from './entities/user.entity.js';
import { UserAccessChangedEvent, UserCreatedEvent, UserEvents } from './events/user.events.js';
import { UserErrors } from './users.errors.js';
import { UsersRepository } from './users.repository.js';

@Injectable()
export class UsersService {
  constructor(
    private readonly users: UsersRepository,
    private readonly passwordHasher: PasswordHasher,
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
    if (await this.users.existsByEmail(email)) {
      throw UserErrors.emailTaken();
    }

    const user = await this.users.save(
      this.users.create({
        email,
        fullName: dto.fullName,
        passwordHash: await this.passwordHasher.hash(dto.password),
        role: dto.role ?? Role.USER,
        preferredLanguage: dto.preferredLanguage ?? 'id',
      }),
    );

    await this.audit.record({
      action: AuditAction.USER_CREATED,
      actorId: actor.id,
      target: { type: 'user', id: user.id },
      meta,
      metadata: { role: user.role },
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
    const roleChanged = dto.role !== undefined && dto.role !== user.role;
    const deactivated = dto.isActive === false && user.isActive;

    // Prevent an admin from locking themselves out or changing their own privileges.
    if (user.id === actor.id && (roleChanged || deactivated)) {
      throw UserErrors.cannotChangeOwnAccess();
    }

    // Explicit field assignment (no `Object.assign(user, dto)`) = no mass assignment.
    if (dto.fullName !== undefined) {
      user.fullName = dto.fullName;
    }
    if (dto.role !== undefined) {
      user.role = dto.role;
    }
    if (dto.isActive !== undefined) {
      user.isActive = dto.isActive;
    }
    if (dto.preferredLanguage !== undefined) {
      user.preferredLanguage = dto.preferredLanguage;
    }
    const saved = await this.users.save(user);

    await this.audit.record({
      action: AuditAction.USER_UPDATED,
      actorId: actor.id,
      target: { type: 'user', id: user.id },
      meta,
      metadata: { changedFields: Object.keys(dto) },
    });
    if (roleChanged || deactivated) {
      await this.events.emitAsync(
        UserEvents.ACCESS_CHANGED,
        new UserAccessChangedEvent(user.id, roleChanged ? 'role-changed' : 'deactivated'),
      );
    }
    return saved;
  }

  async remove(id: string, actor: AuthenticatedUser, meta: RequestMeta): Promise<void> {
    if (id === actor.id) {
      throw UserErrors.cannotChangeOwnAccess();
    }
    await this.getById(id);
    await this.users.softDelete(id);

    await this.audit.record({
      action: AuditAction.USER_DELETED,
      actorId: actor.id,
      target: { type: 'user', id },
      meta,
    });
    await this.events.emitAsync(
      UserEvents.ACCESS_CHANGED,
      new UserAccessChangedEvent(id, 'deleted'),
    );
  }

  // ---------- Used by the auth module ----------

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
}
