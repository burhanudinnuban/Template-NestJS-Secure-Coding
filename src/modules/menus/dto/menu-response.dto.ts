import { ApiProperty } from '@nestjs/swagger';
import { RoleSummaryDto } from '#modules/access-control/dto/role-response.dto.js';
import type { Menu } from '../entities/menu.entity.js';
import { MENU_AREAS, type MenuArea } from '../menu.constants.js';
import type { MenuNode } from '../menu-tree.js';
import { MenuLabelsDto } from './menu-labels.dto.js';

/** Full menu record for the administration page. */
export class MenuResponseDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty() code: string;
  @ApiProperty({ enum: MENU_AREAS }) area: MenuArea;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) parentId: string | null;
  @ApiProperty({ type: MenuLabelsDto }) labels: MenuLabelsDto;
  @ApiProperty({ type: String, nullable: true }) path: string | null;
  @ApiProperty({ type: String, nullable: true }) icon: string | null;
  @ApiProperty() sortOrder: number;
  @ApiProperty() isActive: boolean;
  @ApiProperty() isSystem: boolean;
  @ApiProperty() visibleToAll: boolean;
  @ApiProperty({ type: String, nullable: true }) requiredPermission: string | null;
  @ApiProperty({ type: [RoleSummaryDto] }) roles: RoleSummaryDto[];
  @ApiProperty({ type: String, format: 'date-time' }) updatedAt: Date;

  static fromEntity(menu: Menu): MenuResponseDto {
    return {
      id: menu.id,
      code: menu.code,
      area: menu.area,
      parentId: menu.parentId,
      labels: { id: menu.labels.id, en: menu.labels.en },
      path: menu.path,
      icon: menu.icon,
      sortOrder: menu.sortOrder,
      isActive: menu.isActive,
      isSystem: menu.isSystem,
      visibleToAll: menu.visibleToAll,
      requiredPermission: menu.requiredPermission,
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- an unloaded TypeORM relation is undefined at runtime
      roles: (menu.roles ?? []).map((role) => RoleSummaryDto.fromEntity(role)),
      updatedAt: menu.updatedAt,
    };
  }
}

/** A navigation entry ready to render (already filtered for the current user). */
export class MenuNodeDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty() code: string;
  @ApiProperty({ type: MenuLabelsDto }) labels: MenuLabelsDto;
  @ApiProperty({ type: String, nullable: true }) path: string | null;
  @ApiProperty({ type: String, nullable: true }) icon: string | null;
  @ApiProperty({ description: 'True for https:// links (open in a new tab)' }) external: boolean;
  @ApiProperty({ type: () => [MenuNodeDto] }) children: MenuNodeDto[];

  static fromNode(node: MenuNode): MenuNodeDto {
    return { ...node, children: node.children.map((child) => MenuNodeDto.fromNode(child)) };
  }
}
