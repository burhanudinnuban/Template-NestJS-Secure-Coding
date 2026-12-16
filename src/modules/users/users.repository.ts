import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { DeepPartial } from 'typeorm';
import { Repository } from 'typeorm';
import { escapeLikePattern } from '../../common/database/query.utils.js';
import type { QueryUsersDto } from './dto/query-users.dto.js';
import { User } from './entities/user.entity.js';

/**
 * Data access for users. ALL database queries of the module live here so the service
 * stays focused on business rules and is easy to unit test (mock this class).
 *
 * SQL injection rule: always bind values as parameters (`:name`), never concatenate.
 * Every method that returns a user for the API also loads `roles`.
 */
@Injectable()
export class UsersRepository {
  constructor(@InjectRepository(User) private readonly repository: Repository<User>) {}

  findById(id: string): Promise<User | null> {
    return this.repository.findOne({ where: { id }, relations: { roles: true } });
  }

  /** Without roles: used by flows that only need the identity (e.g. password reset). */
  findByEmail(email: string): Promise<User | null> {
    return this.repository.findOneBy({ email });
  }

  findByEmailWithPassword(email: string): Promise<User | null> {
    return this.repository
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .leftJoinAndSelect('user.roles', 'role')
      .where('user.email = :email', { email })
      .getOne();
  }

  findByIdWithPassword(id: string): Promise<User | null> {
    return this.repository
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.id = :id', { id })
      .getOne();
  }

  existsByEmail(email: string): Promise<boolean> {
    return this.repository.existsBy({ email });
  }

  findPaginated(query: QueryUsersDto): Promise<[User[], number]> {
    const qb = this.repository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.roles', 'role')
      .orderBy('user.createdAt', 'DESC')
      .skip(query.skip)
      .take(query.limit);

    if (query.search) {
      qb.andWhere('(user.email ILIKE :search OR user.fullName ILIKE :search)', {
        search: `%${escapeLikePattern(query.search)}%`,
      });
    }
    if (query.roleId) {
      // EXISTS keeps ALL roles of matching users in the result (a join filter would not).
      qb.andWhere(
        'EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = user.id AND ur.role_id = :roleId)',
        { roleId: query.roleId },
      );
    }
    if (query.isActive !== undefined) {
      qb.andWhere('user.isActive = :isActive', { isActive: query.isActive });
    }
    return qb.getManyAndCount();
  }

  create(data: DeepPartial<User>): User {
    return this.repository.create(data);
  }

  save(user: User): Promise<User> {
    return this.repository.save(user);
  }

  async updateLastLoginAt(id: string, date: Date): Promise<void> {
    await this.repository.update({ id }, { lastLoginAt: date });
  }

  async updatePasswordHash(id: string, passwordHash: string): Promise<void> {
    await this.repository.update({ id }, { passwordHash });
  }

  async softDelete(id: string): Promise<void> {
    await this.repository.softDelete({ id });
  }
}
