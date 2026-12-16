import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import type { CacheService } from '../../infrastructure/redis/cache.service.js';
import type { RolesService } from '../access-control/roles.service.js';
import type { AuditService } from '../audit/audit.service.js';
import type { Menu } from './entities/menu.entity.js';
import type { MenusRepository } from './menus.repository.js';
import { MenusService } from './menus.service.js';

const meta: RequestMeta = { ip: null, userAgent: null, requestId: null };
const admin: AuthenticatedUser = {
  id: 'a1',
  sessionId: 's1',
  roles: ['admin'],
  permissions: ['menus.manage'],
};
const labels = { id: 'Laporan', en: 'Reports' };

const menu = (overrides: Partial<Menu>): Menu =>
  ({
    id: 'm1',
    code: 'reports',
    area: 'dashboard',
    parentId: null,
    labels,
    path: '/reports',
    icon: null,
    sortOrder: 0,
    isActive: true,
    isSystem: false,
    visibleToAll: true,
    requiredPermission: null,
    roles: [],
    ...overrides,
  }) as Menu;

function setup() {
  const repository = {
    findById: vi.fn(),
    findActiveByArea: vi.fn().mockResolvedValue([]),
    existsByCode: vi.fn().mockResolvedValue(false),
    hasChildren: vi.fn().mockResolvedValue(false),
    create: vi.fn((data: Partial<Menu>) => data),
    save: vi.fn((data: Partial<Menu>) => Promise.resolve({ id: 'new', ...data })),
    delete: vi.fn(),
  };
  const roles = {
    getByIds: vi.fn((ids: string[]) => Promise.resolve(ids.map((id) => ({ id, code: id })))),
  };
  const cache = {
    delete: vi.fn(),
    getOrSet: vi.fn((_key: string, _ttl: number, factory: () => Promise<unknown>) => factory()),
  };
  const audit = { record: vi.fn() };
  const service = new MenusService(
    repository as unknown as MenusRepository,
    roles as unknown as RolesService,
    cache as unknown as CacheService,
    audit as unknown as AuditService,
  );
  return { service, repository, cache };
}

describe('MenusService', () => {
  it('creates a menu and clears the navigation cache', async () => {
    const { service, cache } = setup();

    const created = await service.create(
      { code: 'reports', area: 'dashboard', labels, path: '/reports', roleIds: ['r-hr'] },
      admin,
      meta,
    );

    expect(created).toMatchObject({ code: 'reports', visibleToAll: false });
    expect(cache.delete).toHaveBeenCalled();
  });

  it('refuses to restrict a public menu by role or permission', async () => {
    const { service } = setup();

    await expect(
      service.create(
        { code: 'x', area: 'public', labels, path: '/x', roleIds: ['r1'] },
        admin,
        meta,
      ),
    ).rejects.toMatchObject({ code: 'MENU_PUBLIC_RESTRICTED' });
    await expect(
      service.create(
        { code: 'y', area: 'public', labels, path: '/y', requiredPermission: 'users.read' },
        admin,
        meta,
      ),
    ).rejects.toMatchObject({ code: 'MENU_PUBLIC_RESTRICTED' });
  });

  it('allows two levels at most', async () => {
    const { service, repository } = setup();
    repository.findById.mockResolvedValue(menu({ id: 'child', parentId: 'root' }));

    await expect(
      service.create({ code: 'deep', area: 'dashboard', labels, parentId: 'child' }, admin, meta),
    ).rejects.toMatchObject({ code: 'MENU_INVALID_PARENT' });
  });

  it('refuses a parent from another area', async () => {
    const { service, repository } = setup();
    repository.findById.mockResolvedValue(menu({ id: 'pub', area: 'public' }));

    await expect(
      service.create({ code: 'z', area: 'dashboard', labels, parentId: 'pub' }, admin, meta),
    ).rejects.toMatchObject({ code: 'MENU_INVALID_PARENT' });
  });

  it('protects system menus', async () => {
    const { service, repository } = setup();
    repository.findById.mockResolvedValue(menu({ isSystem: true, path: '/users' }));

    await expect(service.update('m1', { path: '/elsewhere' }, admin, meta)).rejects.toMatchObject({
      code: 'MENU_SYSTEM_LOCKED',
    });
    await expect(service.remove('m1', admin, meta)).rejects.toMatchObject({
      code: 'MENU_SYSTEM_LOCKED',
    });
    // Labels, order and visibility of system menus stay editable.
    await expect(
      service.update('m1', { labels, sortOrder: 5 }, admin, meta),
    ).resolves.toMatchObject({ sortOrder: 5 });
  });

  it('cannot delete a group that still has sub-menus', async () => {
    const { service, repository } = setup();
    repository.findById.mockResolvedValue(menu({ path: null }));
    repository.hasChildren.mockResolvedValue(true);

    await expect(service.remove('m1', admin, meta)).rejects.toMatchObject({
      code: 'MENU_HAS_CHILDREN',
    });
  });

  it('filters the dashboard navigation for the current user', async () => {
    const { service, repository } = setup();
    repository.findActiveByArea.mockResolvedValue([
      menu({ code: 'reports', visibleToAll: false, roles: [{ code: 'hr' }] as Menu['roles'] }),
      menu({ id: 'm2', code: 'files', requiredPermission: 'files.read' }),
    ]);

    const nodes = await service.getDashboardNavigation({
      ...admin,
      roles: ['user'],
      permissions: ['files.read'],
    });

    expect(nodes.map((node) => node.code)).toEqual(['files']);
  });
});
