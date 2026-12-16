import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { isDatabaseError, PgErrorCode } from '../../common/database/query.utils.js';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import { CacheService } from '../../infrastructure/redis/cache.service.js';
import { AccessControlEvents } from '../access-control/access-control.events.js';
import { RolesService } from '../access-control/roles.service.js';
import { AuditAction } from '../audit/audit-action.enum.js';
import { AuditService } from '../audit/audit.service.js';
import type { CreateMenuDto } from './dto/create-menu.dto.js';
import type { UpdateMenuDto } from './dto/update-menu.dto.js';
import type { Menu } from './entities/menu.entity.js';
import type { MenuArea } from './menu.constants.js';
import { buildMenuTree, isMenuVisibleTo, type MenuItem, type MenuNode } from './menu-tree.js';
import { MenuErrors } from './menus.errors.js';
import { MenusRepository } from './menus.repository.js';

const CACHE_TTL_SECONDS = 300;
const cacheKey = (area: MenuArea) => `menus:active:${area}`;

/**
 * Menu management + navigation for the frontend.
 *
 * Active menus are cached per area and the cache is cleared on every change (menus or roles).
 * Visibility is only convenience: the API endpoints behind the menus check permissions.
 */
@Injectable()
export class MenusService {
  constructor(
    private readonly menus: MenusRepository,
    private readonly roles: RolesService,
    private readonly cache: CacheService,
    private readonly audit: AuditService,
  ) {}

  // ---------- Navigation ----------

  async getPublicNavigation(): Promise<MenuNode[]> {
    return buildMenuTree(await this.activeItems('public'), () => true);
  }

  async getDashboardNavigation(user: AuthenticatedUser): Promise<MenuNode[]> {
    const items = await this.activeItems('dashboard');
    return buildMenuTree(items, (menu) => isMenuVisibleTo(menu, user));
  }

  // ---------- Administration ----------

  list(area?: MenuArea): Promise<Menu[]> {
    return this.menus.findAll(area);
  }

  async getById(id: string): Promise<Menu> {
    const menu = await this.menus.findById(id);
    if (!menu) {
      throw MenuErrors.notFound();
    }
    return menu;
  }

  async create(dto: CreateMenuDto, actor: AuthenticatedUser, meta: RequestMeta): Promise<Menu> {
    if (await this.menus.existsByCode(dto.code)) {
      throw MenuErrors.codeTaken();
    }
    const parentId = dto.parentId ?? null;
    await this.assertValidParent(dto.area, parentId, null);
    const roles = await this.roles.getByIds(dto.roleIds ?? []);
    this.assertAreaRules(dto.area, roles.length, dto.requiredPermission ?? null);

    let menu: Menu;
    try {
      menu = await this.menus.save(
        this.menus.create({
          code: dto.code,
          area: dto.area,
          parentId,
          labels: { id: dto.labels.id, en: dto.labels.en },
          path: dto.path ?? null,
          icon: dto.icon ?? null,
          sortOrder: dto.sortOrder ?? 0,
          isActive: dto.isActive ?? true,
          isSystem: false,
          // Public menus are, by definition, visible to everyone.
          visibleToAll: dto.area === 'public' ? true : (dto.visibleToAll ?? false),
          requiredPermission: dto.requiredPermission ?? null,
          roles,
        }),
      );
    } catch (error) {
      if (isDatabaseError(error, PgErrorCode.UNIQUE_VIOLATION)) {
        throw MenuErrors.codeTaken();
      }
      throw error;
    }

    await this.audit.record({
      action: AuditAction.MENU_CREATED,
      actorId: actor.id,
      target: { type: 'menu', id: menu.id },
      meta,
      metadata: { code: menu.code, area: menu.area },
    });
    await this.clearCache();
    return menu;
  }

  async update(
    id: string,
    dto: UpdateMenuDto,
    actor: AuthenticatedUser,
    meta: RequestMeta,
  ): Promise<Menu> {
    const menu = await this.getById(id);

    // System menus keep their target, permission and position in the tree.
    if (
      menu.isSystem &&
      ((dto.path !== undefined && dto.path !== menu.path) ||
        (dto.requiredPermission !== undefined &&
          dto.requiredPermission !== menu.requiredPermission) ||
        (dto.parentId !== undefined && dto.parentId !== menu.parentId))
    ) {
      throw MenuErrors.systemMenuLocked();
    }
    if (dto.parentId !== undefined && dto.parentId !== menu.parentId) {
      await this.assertValidParent(menu.area, dto.parentId, menu.id);
      menu.parentId = dto.parentId;
    }
    if (dto.roleIds !== undefined) {
      menu.roles = await this.roles.getByIds(dto.roleIds);
    }
    if (dto.requiredPermission !== undefined) {
      menu.requiredPermission = dto.requiredPermission;
    }
    this.assertAreaRules(menu.area, menu.roles.length, menu.requiredPermission);

    // Explicit assignment (no Object.assign) = no mass assignment.
    if (dto.labels !== undefined) {
      menu.labels = { id: dto.labels.id, en: dto.labels.en };
    }
    if (dto.path !== undefined) {
      menu.path = dto.path;
    }
    if (dto.icon !== undefined) {
      menu.icon = dto.icon;
    }
    if (dto.sortOrder !== undefined) {
      menu.sortOrder = dto.sortOrder;
    }
    if (dto.isActive !== undefined) {
      menu.isActive = dto.isActive;
    }
    if (dto.visibleToAll !== undefined && menu.area === 'dashboard') {
      menu.visibleToAll = dto.visibleToAll;
    }
    const saved = await this.menus.save(menu);

    await this.audit.record({
      action: AuditAction.MENU_UPDATED,
      actorId: actor.id,
      target: { type: 'menu', id: menu.id },
      meta,
      metadata: { code: menu.code, changedFields: Object.keys(dto) },
    });
    await this.clearCache();
    return saved;
  }

  async remove(id: string, actor: AuthenticatedUser, meta: RequestMeta): Promise<void> {
    const menu = await this.getById(id);
    if (menu.isSystem) {
      throw MenuErrors.systemMenuLocked();
    }
    if (await this.menus.hasChildren(menu.id)) {
      throw MenuErrors.hasChildren();
    }
    try {
      await this.menus.delete(menu.id);
    } catch (error) {
      // A child was added between the check and the delete (FK RESTRICT).
      if (isDatabaseError(error, PgErrorCode.FOREIGN_KEY_VIOLATION)) {
        throw MenuErrors.hasChildren();
      }
      throw error;
    }

    await this.audit.record({
      action: AuditAction.MENU_DELETED,
      actorId: actor.id,
      target: { type: 'menu', id: menu.id },
      meta,
      metadata: { code: menu.code },
    });
    await this.clearCache();
  }

  /** Role names/permissions changed or a role was deleted: cached visibility is outdated. */
  @OnEvent(AccessControlEvents.ROLES_CHANGED)
  async clearCache(): Promise<void> {
    await Promise.all([
      this.cache.delete(cacheKey('public')),
      this.cache.delete(cacheKey('dashboard')),
    ]);
  }

  // ---------- Rules ----------

  /** Two levels at most: the parent must be a top-level menu of the same area. */
  private async assertValidParent(
    area: MenuArea,
    parentId: string | null,
    menuId: string | null,
  ): Promise<void> {
    if (parentId === null) {
      return;
    }
    if (parentId === menuId) {
      throw MenuErrors.invalidParent();
    }
    const parent = await this.menus.findById(parentId);
    if (!parent || parent.area !== area || parent.parentId !== null) {
      throw MenuErrors.invalidParent();
    }
    // A menu that already has children cannot itself become a child (max. depth 2).
    if (menuId && (await this.menus.hasChildren(menuId))) {
      throw MenuErrors.invalidParent();
    }
  }

  /** Public menus are visible to everyone: they cannot be restricted. */
  private assertAreaRules(
    area: MenuArea,
    roleCount: number,
    requiredPermission: string | null,
  ): void {
    if (area === 'public' && (roleCount > 0 || requiredPermission !== null)) {
      throw MenuErrors.publicMenuRestricted();
    }
  }

  private activeItems(area: MenuArea): Promise<MenuItem[]> {
    return this.cache.getOrSet(cacheKey(area), CACHE_TTL_SECONDS, async () => {
      const menus = await this.menus.findActiveByArea(area);
      return menus.map((menu) => ({
        id: menu.id,
        code: menu.code,
        parentId: menu.parentId,
        labels: menu.labels,
        path: menu.path,
        icon: menu.icon,
        sortOrder: menu.sortOrder,
        visibleToAll: menu.visibleToAll,
        requiredPermission: menu.requiredPermission,
        roleCodes: menu.roles.map((role) => role.code),
      }));
    });
  }
}
