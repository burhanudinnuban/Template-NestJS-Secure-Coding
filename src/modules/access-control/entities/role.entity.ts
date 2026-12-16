import { Column, Entity, Index, ManyToMany } from 'typeorm';
import { AppBaseEntity } from '../../../common/entities/base.entity.js';
import type { User } from '../../users/entities/user.entity.js';

/**
 * A named group of permissions. System roles (`admin`, `user`) are created by a migration;
 * administrators can add custom roles at runtime.
 *
 * `permissions` holds permission CODES from the catalog (`permission-catalog.ts`).
 * Codes that no longer exist in the code are ignored when access is computed.
 */
@Entity({ name: 'roles' })
@Index('UQ_roles_code', ['code'], { unique: true })
export class Role extends AppBaseEntity {
  /** Stable identifier (kebab-case). Never changes after creation. */
  @Column({ type: 'varchar', length: 50 })
  code: string;

  @Column({ type: 'varchar', length: 100 })
  name: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  description: string | null;

  /** System roles cannot be deleted (see `system-roles.ts`). */
  @Column({ name: 'is_system', type: 'boolean', default: false })
  isSystem: boolean;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  permissions: string[];

  /**
   * Users with this role must use two-factor authentication: until they enrol, they get NO
   * permission at all (see `enforceMfaEnrollment`). On by default for the `admin` role.
   */
  @Column({ name: 'mfa_required', type: 'boolean', default: false })
  mfaRequired: boolean;

  /**
   * Inverse side of `User.roles`. Never loaded — it exists so the database REFUSES to delete
   * a role that is still assigned to a user (`ON DELETE RESTRICT` on `user_roles.role_id`).
   * The target is given by name to avoid a runtime import cycle between the two entities.
   */
  @ManyToMany('User', (user: User) => user.roles, { onDelete: 'RESTRICT' })
  users?: User[];
}
