import type { EventEmitter2 } from '@nestjs/event-emitter';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AccessControlService } from './access-control.service.js';
import type { Role } from './entities/role.entity.js';
import {
  ALL_PERMISSIONS,
  type Permission,
  SUPERADMIN_ONLY_PERMISSIONS,
} from './permission-catalog.js';
import type { RolesRepository } from './roles.repository.js';
import { RolesService } from './roles.service.js';

const meta: RequestMeta = { ip: null, userAgent: null, requestId: null };
const superadmin: AuthenticatedUser = {
  id: 'superadmin-1',
  sessionId: 's1',
  roles: ['superadmin'],
  permissions: [...ALL_PERMISSIONS],
};
/** The application-flow permissions of the `admin` system role (see the SuperadminRole migration). */
const ADMIN_PERMISSIONS: Permission[] = [
  'files.manage-all',
  'files.read',
  'files.write',
  'menus.manage',
  'menus.read',
  'users.create',
  'users.delete',
  'users.read',
  'users.update',
];
const admin: AuthenticatedUser = {
  id: 'admin-1',
  sessionId: 's2',
  roles: ['admin'],
  permissions: ADMIN_PERMISSIONS,
};
/** An actor with few permissions: containment is enforced whatever the guard allowed. */
const limited: AuthenticatedUser = {
  id: 'limited-1',
  sessionId: 's3',
  roles: ['viewer'],
  permissions: ['files.read', 'users.read'],
};

const role = (overrides: Partial<Role>): Role =>
  ({
    id: 'r1',
    code: 'custom',
    name: 'Custom',
    isSystem: false,
    permissions: [],
    ...overrides,
  }) as Role;

function setup() {
  const repository = {
    findAll: vi.fn(),
    findById: vi.fn(),
    findByIds: vi.fn(),
    existsByCode: vi.fn().mockResolvedValue(false),
    countUsers: vi.fn().mockResolvedValue(0),
    create: vi.fn((data: Partial<Role>) => data),
    save: vi.fn((data: Partial<Role>) => Promise.resolve({ id: 'new', ...data })),
    delete: vi.fn(),
  };
  const accessControl = { invalidateAll: vi.fn() };
  const audit = { record: vi.fn() };
  const events = { emitAsync: vi.fn() };
  const service = new RolesService(
    repository as unknown as RolesRepository,
    accessControl as unknown as AccessControlService,
    audit as unknown as AuditService,
    events as unknown as EventEmitter2,
  );
  return { service, repository, accessControl, audit };
}

describe('RolesService', () => {
  it('creates a custom role and invalidates cached permissions', async () => {
    const { service, accessControl, audit } = setup();

    const created = await service.create(
      { code: 'site-manager', name: 'Site Manager', permissions: ['files.write', 'files.read'] },
      superadmin,
      meta,
    );

    expect(created).toMatchObject({
      code: 'site-manager',
      permissions: ['files.read', 'files.write'],
    });
    expect(accessControl.invalidateAll).toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalled();
  });

  it('refuses to create a role with permissions the actor does not have', async () => {
    const { service, repository } = setup();

    await expect(
      service.create(
        { code: 'super', name: 'Super', permissions: ['users.delete'] },
        limited,
        meta,
      ),
    ).rejects.toMatchObject({ code: 'ACCESS_EXCEEDS_OWN_PRIVILEGES' });
    expect(repository.save).not.toHaveBeenCalled();
  });

  it.each(SUPERADMIN_ONLY_PERMISSIONS)(
    'never gives the superadmin-only permission %s to another role, not even as superadmin',
    async (permission) => {
      const { service, repository } = setup();

      await expect(
        service.create(
          { code: 'ops', name: 'Ops', permissions: ['files.read', permission] },
          superadmin,
          meta,
        ),
      ).rejects.toMatchObject({
        code: 'ROLE_PERMISSION_RESERVED',
        details: { permissions: [permission] },
      });

      repository.findById.mockResolvedValue(
        role({ code: 'admin', isSystem: true, permissions: ADMIN_PERMISSIONS }),
      );
      await expect(
        service.update('r1', { permissions: [...ADMIN_PERMISSIONS, permission] }, superadmin, meta),
      ).rejects.toMatchObject({ code: 'ROLE_PERMISSION_RESERVED' });
      expect(repository.save).not.toHaveBeenCalled();
    },
  );

  it('refuses a duplicate code', async () => {
    const { service, repository } = setup();
    repository.existsByCode.mockResolvedValue(true);

    await expect(
      service.create({ code: 'user', name: 'Dup', permissions: [] }, superadmin, meta),
    ).rejects.toMatchObject({ code: 'ROLE_CODE_TAKEN' });
  });

  describe('the superadmin role', () => {
    const superadminRole = () => role({ code: 'superadmin', isSystem: true, mfaRequired: true });

    it('never lets anyone edit its permissions', async () => {
      const { service, repository } = setup();
      repository.findById.mockResolvedValue(superadminRole());

      await expect(
        service.update('r1', { permissions: [] }, superadmin, meta),
      ).rejects.toMatchObject({ code: 'ROLE_SYSTEM_LOCKED' });
    });

    it('never lets anyone switch off two-factor authentication for it', async () => {
      const { service, repository } = setup();
      repository.findById.mockResolvedValue(superadminRole());

      await expect(
        service.update('r1', { mfaRequired: false }, superadmin, meta),
      ).rejects.toMatchObject({ code: 'ROLE_MFA_LOCKED' });
      expect(repository.save).not.toHaveBeenCalled();
    });

    it('can still be renamed', async () => {
      const { service, repository } = setup();
      repository.findById.mockResolvedValue(superadminRole());

      await expect(
        service.update('r1', { name: 'Root', mfaRequired: true }, superadmin, meta),
      ).resolves.toMatchObject({ name: 'Root', mfaRequired: true });
    });

    it('is out of reach for an admin', async () => {
      const { service, repository } = setup();
      repository.findById.mockResolvedValue(superadminRole());

      await expect(service.update('r1', { name: 'x' }, admin, meta)).rejects.toMatchObject({
        code: 'ACCESS_EXCEEDS_OWN_PRIVILEGES',
      });
    });
  });

  it('lets a superadmin change the application-flow permissions of the admin role', async () => {
    const { service, repository } = setup();
    repository.findById.mockResolvedValue(
      role({ code: 'admin', isSystem: true, permissions: ADMIN_PERMISSIONS }),
    );

    await expect(
      service.update('r1', { permissions: [...ADMIN_PERMISSIONS, 'audit.read'] }, superadmin, meta),
    ).resolves.toMatchObject({ permissions: [...ADMIN_PERMISSIONS, 'audit.read'].sort() });
  });

  it('does not let a less privileged user edit a stronger role', async () => {
    const { service, repository } = setup();
    repository.findById.mockResolvedValue(role({ permissions: ['users.delete'] }));

    await expect(service.update('r1', { name: 'x' }, limited, meta)).rejects.toMatchObject({
      code: 'ACCESS_EXCEEDS_OWN_PRIVILEGES',
    });
  });

  it.each(['superadmin', 'admin', 'user'])('cannot delete the system role %s', async (code) => {
    const { service, repository } = setup();
    repository.findById.mockResolvedValue(role({ code, isSystem: true }));

    await expect(service.remove('r1', superadmin, meta)).rejects.toMatchObject({
      code: 'ROLE_SYSTEM_LOCKED',
    });
  });

  it('cannot delete a role that is still assigned', async () => {
    const { service, repository } = setup();
    repository.findById.mockResolvedValue(role({}));
    repository.countUsers.mockResolvedValue(3);

    await expect(service.remove('r1', superadmin, meta)).rejects.toMatchObject({
      code: 'ROLE_IN_USE',
      details: { userCount: 3 },
    });
    expect(repository.delete).not.toHaveBeenCalled();
  });

  it('only offers roles within the actor privileges as assignable', async () => {
    const { service, repository } = setup();
    repository.findAll.mockResolvedValue([
      role({ code: 'superadmin', isSystem: true }),
      role({ code: 'admin', isSystem: true, permissions: ADMIN_PERMISSIONS }),
      role({ code: 'user', isSystem: true, permissions: ['files.read', 'files.write'] }),
      role({ code: 'viewer', permissions: ['files.read'] }),
    ]);

    expect((await service.listAssignable(limited)).map((r) => r.code)).toEqual(['viewer']);
    // An admin can make other admins, but never a superadmin.
    expect((await service.listAssignable(admin)).map((r) => r.code)).toEqual([
      'admin',
      'user',
      'viewer',
    ]);
  });

  it('getByIds fails when one id is unknown (no silent partial assignment)', async () => {
    const { service, repository } = setup();
    repository.findByIds.mockResolvedValue([role({ id: 'a' })]);

    await expect(service.getByIds(['a', 'b'])).rejects.toMatchObject({ code: 'ROLE_NOT_FOUND' });
  });
});
