import {
  assertWithinOwnPrivileges,
  buildUserAccess,
  effectivePermissionsOf,
} from './effective-access.js';
import { ALL_PERMISSIONS } from './permission-catalog.js';

describe('effective access', () => {
  it('gives the admin role every permission, including future ones', () => {
    expect(effectivePermissionsOf({ code: 'admin', permissions: [] })).toEqual([
      ...ALL_PERMISSIONS,
    ]);
  });

  it('drops permission codes that no longer exist in the code', () => {
    expect(
      effectivePermissionsOf({ code: 'custom', permissions: ['files.read', 'legacy.removed'] }),
    ).toEqual(['files.read']);
  });

  it('adds up the permissions of several roles', () => {
    const access = buildUserAccess([
      { code: 'user', permissions: ['files.read', 'files.write'] },
      { code: 'hr', permissions: ['users.read', 'files.read'] },
    ]);
    expect(access).toEqual({
      roles: ['hr', 'user'],
      permissions: ['files.read', 'files.write', 'users.read'],
    });
  });

  it('a user without roles has no permissions (fail closed)', () => {
    expect(buildUserAccess([])).toEqual({ roles: [], permissions: [] });
  });

  describe('assertWithinOwnPrivileges', () => {
    const actor = { permissions: ['users.read', 'users.update'] };

    it('allows granting a subset of your own permissions', () => {
      expect(() => assertWithinOwnPrivileges(actor, ['users.read'])).not.toThrow();
    });

    it('blocks privilege escalation', () => {
      expect(() => assertWithinOwnPrivileges(actor, ['users.read', 'roles.manage'])).toThrow(
        expect.objectContaining({ code: 'ACCESS_EXCEEDS_OWN_PRIVILEGES' }),
      );
    });
  });
});
