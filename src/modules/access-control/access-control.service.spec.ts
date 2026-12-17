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
    isMfaEnabledForUser: vi.fn().mockResolvedValue(false),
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

    expect(access).toEqual({
      roles: ['user'],
      permissions: ['files.read'],
      mfaRequired: false,
      mfaEnrollmentRequired: false,
    });
    expect(roles.findByUserId).toHaveBeenCalledTimes(1);
  });

  it('reloads every user after invalidateAll() (role edited, roles reassigned...)', async () => {
    const { service, roles } = setup();
    await service.getUserAccess('u1');

    roles.findByUserId.mockResolvedValue([{ code: 'user', permissions: [] }]);
    await service.invalidateAll();

    expect(await service.getUserAccess('u1')).toEqual({
      roles: ['user'],
      permissions: [],
      mfaRequired: false,
      mfaEnrollmentRequired: false,
    });
    expect(roles.findByUserId).toHaveBeenCalledTimes(2);
  });

  it('ignores a corrupt cache entry', async () => {
    const { service, roles, store } = setup();
    store.set('rbac:user-access:u1', '{not json');

    await service.getUserAccess('u1');

    expect(roles.findByUserId).toHaveBeenCalledTimes(1);
  });

  it('withholds every permission until a required MFA enrolment is done', async () => {
    const { service, roles } = setup();
    roles.findByUserId.mockResolvedValue([
      { code: 'superadmin', isSystem: true, permissions: [], mfaRequired: true },
    ]);

    const before = await service.getUserAccess('u1');
    expect(before.permissions).toEqual([]);
    expect(before.mfaEnrollmentRequired).toBe(true);

    roles.isMfaEnabledForUser.mockResolvedValue(true);
    await service.invalidateAll();
    const after = await service.getUserAccess('u1');
    expect(after.permissions.length).toBeGreaterThan(0);
    expect(after.mfaEnrollmentRequired).toBe(false);
  });

  it('never trusts a cached entry that grants permissions to a user who must enrol', async () => {
    const { service, roles, store } = setup();
    await service.getUserAccess('u1');
    const key = 'rbac:user-access:u1';
    const entry = JSON.parse(store.get(key) ?? '{}') as {
      access: { permissions: string[]; mfaEnrollmentRequired: boolean };
    };
    entry.access.permissions = ['roles.manage'];
    entry.access.mfaEnrollmentRequired = true;
    store.set(key, JSON.stringify(entry));

    expect((await service.getUserAccess('u1')).permissions).toEqual([]);
    expect(roles.findByUserId).toHaveBeenCalledTimes(1);
  });
});
