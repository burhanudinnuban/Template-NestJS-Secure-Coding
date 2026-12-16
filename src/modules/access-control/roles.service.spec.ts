import type { EventEmitter2 } from '@nestjs/event-emitter';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AccessControlService } from './access-control.service.js';
import type { Role } from './entities/role.entity.js';
import { ALL_PERMISSIONS } from './permission-catalog.js';
import type { RolesRepository } from './roles.repository.js';
import { RolesService } from './roles.service.js';

const meta: RequestMeta = { ip: null, userAgent: null, requestId: null };
const admin: AuthenticatedUser = {
  id: 'admin-1',
  sessionId: 's1',
  roles: ['admin'],
  permissions: [...ALL_PERMISSIONS],
};
/** A custom "role manager" that may manage roles but not users. */
const roleManager: AuthenticatedUser = {
  id: 'rm-1',
  sessionId: 's2',
  roles: ['role-manager'],
  permissions: ['roles.read', 'roles.manage', 'files.read'],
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
      admin,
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
        roleManager,
        meta,
      ),
    ).rejects.toMatchObject({ code: 'ACCESS_EXCEEDS_OWN_PRIVILEGES' });
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('refuses a duplicate code', async () => {
    const { service, repository } = setup();
    repository.existsByCode.mockResolvedValue(true);

    await expect(
      service.create({ code: 'user', name: 'Dup', permissions: [] }, admin, meta),
    ).rejects.toMatchObject({ code: 'ROLE_CODE_TAKEN' });
  });

  it('never lets anyone edit the permissions of the admin role', async () => {
    const { service, repository } = setup();
    repository.findById.mockResolvedValue(role({ code: 'admin', isSystem: true }));

    await expect(service.update('r1', { permissions: [] }, admin, meta)).rejects.toMatchObject({
      code: 'ROLE_SYSTEM_LOCKED',
    });
  });

  it('does not let a less privileged user edit a stronger role', async () => {
    const { service, repository } = setup();
    repository.findById.mockResolvedValue(role({ permissions: ['users.delete'] }));

    await expect(service.update('r1', { name: 'x' }, roleManager, meta)).rejects.toMatchObject({
      code: 'ACCESS_EXCEEDS_OWN_PRIVILEGES',
    });
  });

  it('cannot delete a system role', async () => {
    const { service, repository } = setup();
    repository.findById.mockResolvedValue(role({ code: 'user', isSystem: true }));

    await expect(service.remove('r1', admin, meta)).rejects.toMatchObject({
      code: 'ROLE_SYSTEM_LOCKED',
    });
  });

  it('cannot delete a role that is still assigned', async () => {
    const { service, repository } = setup();
    repository.findById.mockResolvedValue(role({}));
    repository.countUsers.mockResolvedValue(3);

    await expect(service.remove('r1', admin, meta)).rejects.toMatchObject({
      code: 'ROLE_IN_USE',
      details: { userCount: 3 },
    });
    expect(repository.delete).not.toHaveBeenCalled();
  });

  it('only offers roles within the actor privileges as assignable', async () => {
    const { service, repository } = setup();
    repository.findAll.mockResolvedValue([
      role({ code: 'admin', isSystem: true }),
      role({ code: 'viewer', permissions: ['files.read'] }),
    ]);

    const assignable = await service.listAssignable(roleManager);

    expect(assignable.map((r) => r.code)).toEqual(['viewer']);
  });

  it('getByIds fails when one id is unknown (no silent partial assignment)', async () => {
    const { service, repository } = setup();
    repository.findByIds.mockResolvedValue([role({ id: 'a' })]);

    await expect(service.getByIds(['a', 'b'])).rejects.toMatchObject({ code: 'ROLE_NOT_FOUND' });
  });
});
