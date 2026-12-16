import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  JoinTable,
  ManyToMany,
  ManyToOne,
} from 'typeorm';
import { AppBaseEntity } from '../../../common/entities/base.entity.js';
import { Role } from '../../access-control/entities/role.entity.js';
import type { MenuArea, MenuLabels } from '../menu.constants.js';

/**
 * A navigation entry, editable by administrators.
 *
 * Visibility in the dashboard sidebar (area "dashboard"):
 *   (visibleToAll OR the user has one of `roles`) AND (no `requiredPermission` OR the user has it)
 * Public menus (area "public") are visible to everyone.
 *
 * Hiding a menu is only convenience — every API endpoint checks permissions itself.
 * At most two levels: a top-level item may have children (a group); children have none.
 */
@Entity({ name: 'menus' })
@Index('UQ_menus_code', ['code'], { unique: true })
@Index('IDX_menus_area', ['area'])
@Check('CHK_menus_area', `"area" IN ('public', 'dashboard')`)
export class Menu extends AppBaseEntity {
  /** Stable identifier (kebab-case). Never changes after creation. */
  @Column({ type: 'varchar', length: 50 })
  code: string;

  @Column({ type: 'varchar', length: 20 })
  area: MenuArea;

  /** Not loaded by default — use `parentId`. RESTRICT: a group with children cannot be deleted. */
  @ManyToOne(() => Menu, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'parent_id' })
  parent?: Menu | null;

  @Column({ name: 'parent_id', type: 'uuid', nullable: true })
  parentId: string | null;

  @Column({ type: 'jsonb' })
  labels: MenuLabels;

  /** Internal path (`/users`) or `https://` URL. Null = group header without a link. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  path: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  icon: string | null;

  @Column({ name: 'sort_order', type: 'integer', default: 0 })
  sortOrder: number;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  /** System menus (created by migrations) cannot be deleted; their path/permission are fixed. */
  @Column({ name: 'is_system', type: 'boolean', default: false })
  isSystem: boolean;

  @Column({ name: 'visible_to_all', type: 'boolean', default: false })
  visibleToAll: boolean;

  @Column({ name: 'required_permission', type: 'varchar', length: 100, nullable: true })
  requiredPermission: string | null;

  /** Roles that see this menu. Deleting a role removes it from menus (CASCADE). */
  @ManyToMany(() => Role, { onDelete: 'CASCADE' })
  @JoinTable({
    name: 'menu_roles',
    joinColumn: { name: 'menu_id', referencedColumnName: 'id' },
    inverseJoinColumn: { name: 'role_id', referencedColumnName: 'id' },
  })
  roles: Role[];
}
