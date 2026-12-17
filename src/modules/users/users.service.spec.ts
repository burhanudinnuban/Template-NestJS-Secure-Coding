import type { EventEmitter2 } from '@nestjs/event-emitter';
import type { AuthenticatedUser } from '#common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '#common/interfaces/request-meta.interface.js';
import type { PasswordHasher } from '#common/security/password-hasher.service.js';
import type { AccessControlService } from '#modules/access-control/access-control.service.js';
import type { Role } from '#modules/access-control/entities/role.entity.js';
import { ALL_PERMISSIONS } from '#modules/access-control/permission-catalog.js';
import type { RolesService } from '#modules/access-control/roles.service.js';
import type { AuditService } from '#modules/audit/audit.service.js';
import type { User } from './entities/user.entity.js';
import { UserEvents } from './events/user.events.js';
import type { UsersRepository } from './users.repository.js';
import { UsersService } from './users.service.js';

const meta: RequestMeta = { ip: null, userAgent: null, requestId: null };
/** Application-flow permissions of the `admin` system role (see the SuperadminRole migration). */
const ADMIN_PERMISSIONS = [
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
const superadminRole = {
  id: 'role-superadmin',
  code: 'superadmin',
  name: 'Super Administrator',
  isSystem: true,
  permissions: [],
} as unknown as Role;
const adminRole = {
  id: 'role-admin',
  code: 'admin',
  name: 'Administrator',
  isSystem: true,
  permissions: ADMIN_PERMISSIONS,
} as unknown as Role;
const userRole = {
  id: 'role-user',
  code: 'user',
  name: 'User',
  isSystem: true,
  permissions: ['files.read'],
} as unknown as Role;

const superadmin: AuthenticatedUser = {
  id: 'superadmin-1',
  sessionId: 's1',
  roles: ['superadmin'],
  permissions: [...ALL_PERMISSIONS],
};
const admin: AuthenticatedUser = {
  id: 'admin-1',
  sessionId: 's3',
  roles: ['admin'],
  permissions: ADMIN_PERMISSIONS,
};
/** Custom role that may manage users — but is not an admin. */
const userManager: AuthenticatedUser = {
  id: 'manager-1',
  sessionId: 's2',
  roles: ['user-manager'],
  permissions: ['users.read', 'users.create', 'users.update', 'users.delete', 'files.read'],
};

const target = (roles: Role[]): User =>
  ({ id: 'target-1', email: 't@example.com', fullName: 'T', isActive: true, roles }) as User;

function setup(existing: User = target([userRole])) {
  const repository = {
    findById: vi.fn().mockResolvedValue(existing),
    existsByEmail: vi.fn().mockResolvedValue(false),
    create: vi.fn((data: Partial<User>) => data),
    save: vi.fn((data: Partial<User>) => Promise.resolve({ id: 'new-user', ...data })),
    softDelete: vi.fn(),
    disableMfa: vi.fn(),
  };
  const passwordHasher = { hash: vi.fn().mockResolvedValue('hash') };
  const roles = {
    getByIds: vi.fn((ids: string[]) =>
      Promise.resolve(
        [superadminRole, adminRole, userRole].filter((role) => ids.includes(role.id)),
      ),
    ),
    getDefaultRole: vi.fn().mockResolvedValue(userRole),
  };
  const accessControl = { invalidateAll: vi.fn() };
  const audit = { record: vi.fn() };
  const events = { emitAsync: vi.fn() };
  const service = new UsersService(
    repository as unknown as UsersRepository,
    passwordHasher as unknown as PasswordHasher,
    roles as unknown as RolesService,
    accessControl as unknown as AccessControlService,
    audit as unknown as AuditService,
    events as unknown as EventEmitter2,
  );
  return { service, repository, accessControl, events };
}

const newUser = { email: 'new@example.com', fullName: 'New', password: 'Str0ng-Passw0rd!' };

describe('UsersService (RBAC)', () => {
  it('gives new users the default role when none is specified', async () => {
    const { service, repository } = setup();

    await service.create(newUser, superadmin, meta);

    expect(repository.save).toHaveBeenCalledWith(expect.objectContaining({ roles: [userRole] }));
  });

  it('blocks a user manager from creating an admin (privilege escalation)', async () => {
    const { service, repository } = setup();

    await expect(
      service.create({ ...newUser, roleIds: ['role-admin'] }, userManager, meta),
    ).rejects.toMatchObject({ code: 'ACCESS_EXCEEDS_OWN_PRIVILEGES' });
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('blocks a user manager from editing or deleting an admin account', async () => {
    const { service } = setup(target([adminRole]));

    await expect(
      service.update('target-1', { isActive: false }, userManager, meta),
    ).rejects.toMatchObject({ code: 'ACCESS_EXCEEDS_OWN_PRIVILEGES' });
    await expect(service.remove('target-1', userManager, meta)).rejects.toMatchObject({
      code: 'ACCESS_EXCEEDS_OWN_PRIVILEGES',
    });
  });

  describe('admin vs superadmin', () => {
    it('lets an admin create another admin (within its own permissions)', async () => {
      const { service, repository } = setup();

      await service.create({ ...newUser, roleIds: ['role-admin'] }, admin, meta);

      expect(repository.save).toHaveBeenCalledWith(expect.objectContaining({ roles: [adminRole] }));
    });

    it('blocks an admin from creating a superadmin or promoting someone to it', async () => {
      const { service, repository } = setup();

      await expect(
        service.create({ ...newUser, roleIds: ['role-superadmin'] }, admin, meta),
      ).rejects.toMatchObject({ code: 'ACCESS_EXCEEDS_OWN_PRIVILEGES' });
      await expect(
        service.update('target-1', { roleIds: ['role-superadmin'] }, admin, meta),
      ).rejects.toMatchObject({ code: 'ACCESS_EXCEEDS_OWN_PRIVILEGES' });
      expect(repository.save).not.toHaveBeenCalled();
    });

    it('blocks an admin from editing, deleting or resetting the MFA of a superadmin', async () => {
      const { service, repository } = setup({
        ...target([superadminRole]),
        mfaEnabledAt: new Date(),
      });

      await expect(
        service.update('target-1', { isActive: false }, admin, meta),
      ).rejects.toMatchObject({ code: 'ACCESS_EXCEEDS_OWN_PRIVILEGES' });
      await expect(service.remove('target-1', admin, meta)).rejects.toMatchObject({
        code: 'ACCESS_EXCEEDS_OWN_PRIVILEGES',
      });
      await expect(service.resetMfa('target-1', admin, meta)).rejects.toMatchObject({
        code: 'ACCESS_EXCEEDS_OWN_PRIVILEGES',
      });
      expect(repository.save).not.toHaveBeenCalled();
      expect(repository.disableMfa).not.toHaveBeenCalled();
    });
  });

  it('refuses to change your own roles', async () => {
    const { service } = setup({ ...target([superadminRole]), id: superadmin.id });

    await expect(
      service.update(superadmin.id, { roleIds: ['role-user'] }, superadmin, meta),
    ).rejects.toMatchObject({ code: 'USER_CANNOT_CHANGE_OWN_ACCESS' });
  });

  it('applies a role change immediately (cache invalidated, no forced logout)', async () => {
    const { service, accessControl, events } = setup();

    await service.update('target-1', { roleIds: ['role-admin', 'role-user'] }, superadmin, meta);

    expect(accessControl.invalidateAll).toHaveBeenCalled();
    expect(events.emitAsync).not.toHaveBeenCalledWith(UserEvents.ACCESS_CHANGED, expect.anything());
  });

  it('revokes the sessions of a deactivated user', async () => {
    const { service, events } = setup();

    await service.update('target-1', { isActive: false }, superadmin, meta);

    expect(events.emitAsync).toHaveBeenCalledWith(
      UserEvents.ACCESS_CHANGED,
      expect.objectContaining({ userId: 'target-1', reason: 'deactivated' }),
    );
  });

  it('unassigns roles before soft-deleting (deleted users never block a role deletion)', async () => {
    const { service, repository } = setup();

    await service.remove('target-1', superadmin, meta);

    expect(repository.save).toHaveBeenCalledWith(expect.objectContaining({ roles: [] }));
    expect(repository.softDelete).toHaveBeenCalledWith('target-1');
  });
});

describe('UsersService.resetMfa', () => {
  const enrolled = (roles: Role[]): User => ({ ...target(roles), mfaEnabledAt: new Date() });

  it('turns MFA off, drops cached permissions and revokes every session', async () => {
    const { service, repository, accessControl, events } = setup(enrolled([userRole]));

    await service.resetMfa('target-1', superadmin, meta);

    expect(repository.disableMfa).toHaveBeenCalledWith('target-1');
    expect(accessControl.invalidateAll).toHaveBeenCalled();
    expect(events.emitAsync).toHaveBeenCalledWith(
      UserEvents.ACCESS_CHANGED,
      expect.objectContaining({ userId: 'target-1', reason: 'mfa-reset' }),
    );
  });

  it('refuses to reset your own MFA (use the profile page)', async () => {
    const { service, repository } = setup(enrolled([superadminRole]));

    await expect(service.resetMfa(superadmin.id, superadmin, meta)).rejects.toMatchObject({
      code: 'USER_CANNOT_RESET_OWN_MFA',
    });
    expect(repository.disableMfa).not.toHaveBeenCalled();
  });

  it('blocks a user manager from resetting the MFA of an admin', async () => {
    const { service, repository } = setup(enrolled([adminRole]));

    await expect(service.resetMfa('target-1', userManager, meta)).rejects.toMatchObject({
      code: 'ACCESS_EXCEEDS_OWN_PRIVILEGES',
    });
    expect(repository.disableMfa).not.toHaveBeenCalled();
  });

  it('reports when MFA is not enabled', async () => {
    const { service } = setup({ ...target([userRole]), mfaEnabledAt: null });

    await expect(service.resetMfa('target-1', superadmin, meta)).rejects.toMatchObject({
      code: 'USER_MFA_NOT_ENABLED',
    });
  });
});
