import type { Redis } from 'ioredis';
import { AccessControlService } from './access-control.service.js';
import type { RolesRepository } from './roles.repository.js';

function setup() {
  const store = new Map<string, string>();
  const redis = {
    mget: vi.fn((...keys: string[]) => Promise.resolve(keys.map((key) => store.get(key) ?? null))),
    set: vi.fn((key: string, value: string) => {
      store.set(key, value);
      return Promise.resolve('OK');
    }),
    incr: vi.fn((key: string) => {
      store.set(key, String(Number(store.get(key) ?? 0) + 1));
      return Promise.resolve(Number(store.get(key)));
    }),
  };
  const roles = {
    findByUserId: vi.fn().mockResolvedValue([{ code: 'user', permissions: ['files.read'] }]),
  };
  const service = new AccessControlService(
    redis as unknown as Redis,
    roles as unknown as RolesRepository,
  );
  return { service, roles, store };
}

describe('AccessControlService', () => {
  it('loads access from the database once, then from the cache', async () => {
    const { service, roles } = setup();

    await service.getUserAccess('u1');
    const access = await service.getUserAccess('u1');

    expect(access).toEqual({ roles: ['user'], permissions: ['files.read'] });
    expect(roles.findByUserId).toHaveBeenCalledTimes(1);
  });

  it('reloads every user after invalidateAll() (role edited, roles reassigned...)', async () => {
    const { service, roles } = setup();
    await service.getUserAccess('u1');

    roles.findByUserId.mockResolvedValue([{ code: 'user', permissions: [] }]);
    await service.invalidateAll();

    expect(await service.getUserAccess('u1')).toEqual({ roles: ['user'], permissions: [] });
    expect(roles.findByUserId).toHaveBeenCalledTimes(2);
  });

  it('ignores a corrupt cache entry', async () => {
    const { service, roles, store } = setup();
    store.set('rbac:user-access:u1', '{not json');

    await service.getUserAccess('u1');

    expect(roles.findByUserId).toHaveBeenCalledTimes(1);
  });
});
