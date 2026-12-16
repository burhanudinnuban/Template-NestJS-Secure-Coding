import { buildMenuTree, isMenuVisibleTo, type MenuItem } from './menu-tree.js';

const item = (overrides: Partial<MenuItem>): MenuItem => ({
  id: overrides.code ?? 'x',
  code: 'x',
  parentId: null,
  labels: { id: 'X', en: 'X' },
  path: '/x',
  icon: null,
  sortOrder: 0,
  visibleToAll: true,
  requiredPermission: null,
  roleCodes: [],
  ...overrides,
});

const viewer = { roles: ['user'], permissions: ['files.read'] };

describe('isMenuVisibleTo', () => {
  it('shows "visible to all" menus to every signed-in user', () => {
    expect(isMenuVisibleTo(item({}), viewer)).toBe(true);
  });

  it('shows role-restricted menus only to those roles', () => {
    expect(isMenuVisibleTo(item({ visibleToAll: false, roleCodes: ['user'] }), viewer)).toBe(true);
    expect(isMenuVisibleTo(item({ visibleToAll: false, roleCodes: ['admin'] }), viewer)).toBe(
      false,
    );
  });

  it('fails closed: a restricted menu without roles is visible to nobody', () => {
    expect(isMenuVisibleTo(item({ visibleToAll: false, roleCodes: [] }), viewer)).toBe(false);
  });

  it('also requires the menu permission, if any', () => {
    expect(isMenuVisibleTo(item({ requiredPermission: 'files.read' }), viewer)).toBe(true);
    expect(isMenuVisibleTo(item({ requiredPermission: 'users.read' }), viewer)).toBe(false);
  });
});

describe('buildMenuTree', () => {
  const menus = [
    item({ code: 'profile', sortOrder: 100 }),
    item({ code: 'dashboard', sortOrder: 10 }),
    item({ code: 'admin', path: null, sortOrder: 90 }),
    item({ code: 'users', parentId: 'admin', requiredPermission: 'users.read' }),
    item({ code: 'docs', path: 'https://docs.example.com', sortOrder: 50 }),
  ];

  it('sorts, nests and filters menus', () => {
    const tree = buildMenuTree(menus, (menu) => isMenuVisibleTo(menu, viewer));
    // "admin" is dropped: it has no link and its only child is not visible.
    expect(tree.map((node) => node.code)).toEqual(['dashboard', 'docs', 'profile']);
    expect(tree.find((node) => node.code === 'docs')?.external).toBe(true);
  });

  it('keeps a group when at least one child is visible', () => {
    const admin = { roles: ['admin'], permissions: ['users.read'] };
    const tree = buildMenuTree(menus, (menu) => isMenuVisibleTo(menu, admin));
    const group = tree.find((node) => node.code === 'admin');
    expect(group?.children.map((child) => child.code)).toEqual(['users']);
  });

  it('hides the children of a hidden parent', () => {
    const tree = buildMenuTree(menus, (menu) => menu.code !== 'admin');
    expect(tree.some((node) => node.children.length > 0)).toBe(false);
  });
});
