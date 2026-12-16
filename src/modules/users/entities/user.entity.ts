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

  // ---------- Two-factor authentication (TOTP) ----------

  /** When the user enrolled an authenticator app; `null` = two-factor authentication is off. */
  @Column({ name: 'mfa_enabled_at', type: 'timestamptz', nullable: true })
  mfaEnabledAt: Date | null;

  /** TOTP secret, encrypted with MfaCryptoService. `select: false` -> loaded only on purpose. */
  @Column({ name: 'mfa_secret', type: 'varchar', length: 255, nullable: true, select: false })
  mfaSecret: string | null;

  /** Last accepted TOTP time step: a code can never be used twice (replay protection). */
  @Column({ name: 'mfa_last_used_step', type: 'integer', nullable: true, select: false })
  mfaLastUsedStep: number | null;

  /** HMACs of the recovery codes that are still unused. */
  @Column({
    name: 'mfa_recovery_codes',
    type: 'text',
    array: true,
    default: () => "'{}'",
    select: false,
  })
  mfaRecoveryCodes: string[];
}
