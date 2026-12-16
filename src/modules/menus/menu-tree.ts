import { isExternalMenuPath } from './menu-path.js';
import type { MenuLabels } from './menu.constants.js';

/** Flat, cache-friendly projection of an active menu (see MenusService). */
export interface MenuItem {
  id: string;
  code: string;
  parentId: string | null;
  labels: MenuLabels;
  path: string | null;
  icon: string | null;
  sortOrder: number;
  visibleToAll: boolean;
  requiredPermission: string | null;
  roleCodes: string[];
}

export interface MenuNode {
  id: string;
  code: string;
  labels: MenuLabels;
  path: string | null;
  icon: string | null;
  external: boolean;
  children: MenuNode[];
}

export interface MenuViewer {
  roles: readonly string[];
  permissions: readonly string[];
}

/** Visibility rule of dashboard menus (documented on the Menu entity). */
export function isMenuVisibleTo(menu: MenuItem, viewer: MenuViewer): boolean {
  if (menu.requiredPermission && !viewer.permissions.includes(menu.requiredPermission)) {
    return false;
  }
  return menu.visibleToAll || menu.roleCodes.some((code) => viewer.roles.includes(code));
}

/**
 * Builds the two-level navigation tree from active menus:
 *  - children of a hidden (or inactive) parent are hidden too,
 *  - a group without a link and without visible children is dropped.
 */
export function buildMenuTree(
  items: readonly MenuItem[],
  isVisible: (menu: MenuItem) => boolean,
): MenuNode[] {
  const visible = [...items]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code))
    .filter(isVisible);

  return visible
    .filter((menu) => menu.parentId === null)
    .flatMap((root) => {
      const children = visible
        .filter((menu) => menu.parentId === root.id)
        .map((child) => toNode(child, []));
      if (!root.path && children.length === 0) {
        return [];
      }
      return [toNode(root, children)];
    });
}

function toNode(menu: MenuItem, children: MenuNode[]): MenuNode {
  return {
    id: menu.id,
    code: menu.code,
    labels: menu.labels,
    path: menu.path,
    icon: menu.icon,
    external: menu.path !== null && isExternalMenuPath(menu.path),
    children,
  };
}
