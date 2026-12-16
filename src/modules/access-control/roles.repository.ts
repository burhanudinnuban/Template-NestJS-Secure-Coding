import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type DeepPartial, In, Repository } from 'typeorm';
import { Role } from './entities/role.entity.js';

/** All database access for roles. Values are always bound as parameters. */
@Injectable()
export class RolesRepository {
  constructor(@InjectRepository(Role) private readonly repository: Repository<Role>) {}

  findAll(): Promise<Role[]> {
    return this.repository.find({ order: { isSystem: 'DESC', name: 'ASC' } });
  }

  findById(id: string): Promise<Role | null> {
    return this.repository.findOneBy({ id });
  }

  findByIds(ids: readonly string[]): Promise<Role[]> {
    return ids.length === 0 ? Promise.resolve([]) : this.repository.findBy({ id: In([...ids]) });
  }

  findByCode(code: string): Promise<Role | null> {
    return this.repository.findOneBy({ code });
  }

  existsByCode(code: string): Promise<boolean> {
    return this.repository.existsBy({ code });
  }

  /** Roles assigned to a (not deleted) user. */
  findByUserId(userId: string): Promise<Role[]> {
    return this.repository
      .createQueryBuilder('role')
      .innerJoin('user_roles', 'ur', 'ur.role_id = role.id')
      .innerJoin('users', 'u', 'u.id = ur.user_id AND u.deleted_at IS NULL')
      .where('ur.user_id = :userId', { userId })
      .getMany();
  }

  /** Whether the user has enrolled an authenticator app (two-factor authentication). */
  async isMfaEnabledForUser(userId: string): Promise<boolean> {
    const row = await this.repository.manager
      .createQueryBuilder()
      .select('u.mfa_enabled_at IS NOT NULL', 'enabled')
      .from('users', 'u')
      .where('u.id = :userId AND u.deleted_at IS NULL', { userId })
      .getRawOne<{ enabled: boolean }>();
    return row?.enabled === true;
  }

  /** Number of (not deleted) users per role id. */
  async countUsersByRole(): Promise<Map<string, number>> {
    const rows = await this.repository
      .createQueryBuilder('role')
      .select('role.id', 'roleId')
      .addSelect('COUNT(u.id)', 'count')
      .leftJoin('user_roles', 'ur', 'ur.role_id = role.id')
      .leftJoin('users', 'u', 'u.id = ur.user_id AND u.deleted_at IS NULL')
      .groupBy('role.id')
      .getRawMany<{ roleId: string; count: string }>();
    return new Map(rows.map((row) => [row.roleId, Number(row.count)]));
  }

  async countUsers(roleId: string): Promise<number> {
    const row = await this.repository
      .createQueryBuilder('role')
      .select('COUNT(u.id)', 'count')
      .innerJoin('user_roles', 'ur', 'ur.role_id = role.id')
      .innerJoin('users', 'u', 'u.id = ur.user_id AND u.deleted_at IS NULL')
      .where('role.id = :roleId', { roleId })
      .getRawOne<{ count: string }>();
    return Number(row?.count ?? 0);
  }

  create(data: DeepPartial<Role>): Role {
    return this.repository.create(data);
  }

  save(role: Role): Promise<Role> {
    return this.repository.save(role);
  }

  async delete(id: string): Promise<void> {
    await this.repository.delete({ id });
  }
}
