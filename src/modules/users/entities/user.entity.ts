import { Column, Entity, Index, JoinTable, ManyToMany } from 'typeorm';
import { SoftDeletableEntity } from '../../../common/entities/base.entity.js';
import { Role } from '../../access-control/entities/role.entity.js';

@Entity({ name: 'users' })
@Index('UQ_users_email', ['email'], { unique: true, where: '"deleted_at" IS NULL' })
export class User extends SoftDeletableEntity {
  /** Always stored lower-cased (see `normalizeEmail`). */
  @Column({ type: 'varchar', length: 254 })
  email: string;

  @Column({ name: 'full_name', type: 'varchar', length: 150 })
  fullName: string;

  /** Argon2id hash. `select: false` -> never loaded unless explicitly requested. */
  @Column({ name: 'password_hash', type: 'varchar', length: 255, select: false })
  passwordHash: string;

  /**
   * Roles of the user (RBAC). A user may have several roles; their permissions add up.
   * Join table `user_roles`: removing a user removes its assignments (CASCADE); a role that
   * is still assigned cannot be deleted (RESTRICT, declared on `Role.users`).
   */
  @ManyToMany(() => Role, (role) => role.users, { onDelete: 'CASCADE' })
  @JoinTable({
    name: 'user_roles',
    joinColumn: { name: 'user_id', referencedColumnName: 'id' },
    inverseJoinColumn: { name: 'role_id', referencedColumnName: 'id' },
  })
  roles: Role[];

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @Column({ name: 'preferred_language', type: 'varchar', length: 5, default: 'id' })
  preferredLanguage: string;

  @Column({ name: 'last_login_at', type: 'timestamptz', nullable: true })
  lastLoginAt: Date | null;
}
