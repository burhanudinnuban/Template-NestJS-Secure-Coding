import { Check, Column, Entity, Index } from 'typeorm';
import { SoftDeletableEntity } from '../../../common/entities/base.entity.js';
import { Role } from '../../../common/enums/role.enum.js';

@Entity({ name: 'users' })
@Index('UQ_users_email', ['email'], { unique: true, where: '"deleted_at" IS NULL' })
@Check('CHK_users_role', `"role" IN ('admin', 'user')`)
export class User extends SoftDeletableEntity {
  /** Always stored lower-cased (see `normalizeEmail`). */
  @Column({ type: 'varchar', length: 254 })
  email: string;

  @Column({ name: 'full_name', type: 'varchar', length: 150 })
  fullName: string;

  /** Argon2id hash. `select: false` -> never loaded unless explicitly requested. */
  @Column({ name: 'password_hash', type: 'varchar', length: 255, select: false })
  passwordHash: string;

  @Column({ type: 'varchar', length: 20, default: Role.USER })
  role: Role;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @Column({ name: 'preferred_language', type: 'varchar', length: 5, default: 'id' })
  preferredLanguage: string;

  @Column({ name: 'last_login_at', type: 'timestamptz', nullable: true })
  lastLoginAt: Date | null;
}
