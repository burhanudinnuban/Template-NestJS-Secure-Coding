import {
  assertWithinOwnPrivileges,
  buildUserAccess,
  effectivePermissionsOf,
  enforceMfaEnrollment,
  grantsAllPermissions,
} from './effective-access.js';
import { ALL_PERMISSIONS, SUPERADMIN_ONLY_PERMISSIONS } from './permission-catalog.js';

describe('effective access', () => {
  it('gives the superadmin role every permission, including future ones', () => {
    expect(effectivePermissionsOf({ code: 'superadmin', isSystem: true, permissions: [] })).toEqual(
      [...ALL_PERMISSIONS],
    );
    expect(grantsAllPermissions({ code: 'superadmin', isSystem: true })).toBe(true);
  });

  it('never makes a custom role all-powerful because of its code', () => {
    const impostor = { code: 'superadmin', isSystem: false, permissions: ['files.read'] };
    expect(grantsAllPermissions(impostor)).toBe(false);
    expect(effectivePermissionsOf(impostor)).toEqual(['files.read']);
  });

  it('limits the admin role to the permissions it was given', () => {
    const admin = { code: 'admin', isSystem: true, permissions: ['users.read', 'menus.manage'] };
    expect(grantsAllPermissions(admin)).toBe(false);
    expect(effectivePermissionsOf(admin)).toEqual(['users.read', 'menus.manage']);
  });

  it('drops superadmin-only permissions stored on any other role', () => {
    expect(
      effectivePermissionsOf({
        code: 'admin',
        isSystem: true,
        permissions: ['users.read', ...SUPERADMIN_ONLY_PERMISSIONS],
      }),
    ).toEqual(['users.read']);
  });

  it('drops permission codes that no longer exist in the code', () => {
    expect(
      effectivePermissionsOf({
        code: 'custom',
        isSystem: false,
        permissions: ['files.read', 'legacy.removed'],
      }),
    ).toEqual(['files.read']);
  });

  it('adds up the permissions of several roles', () => {
    const access = buildUserAccess([
      { code: 'user', isSystem: true, permissions: ['files.read', 'files.write'] },
      { code: 'hr', isSystem: false, permissions: ['users.read', 'files.read'] },
    ]);
    expect(access).toEqual({
      roles: ['hr', 'user'],
      permissions: ['files.read', 'files.write', 'users.read'],
      mfaRequired: false,
      mfaEnrollmentRequired: false,
    });
  });

  it('a user without roles has no permissions (fail closed)', () => {
    expect(buildUserAccess([])).toEqual({
      roles: [],
      permissions: [],
      mfaRequired: false,
      mfaEnrollmentRequired: false,
    });
  });

  describe('two-factor authentication required by a role', () => {
    const roles = [
      { code: 'user', isSystem: true, permissions: ['files.read'] },
      { code: 'hr', isSystem: false, permissions: ['users.read'], mfaRequired: true },
    ];

    it('grants nothing until the user has enrolled', () => {
      const access = enforceMfaEnrollment(buildUserAccess(roles), false);
      expect(access).toEqual({
        roles: ['hr', 'user'],
        permissions: [],
        mfaRequired: true,
        mfaEnrollmentRequired: true,
      });
    });

    it("grants the roles' permissions once enrolled", () => {
      const access = enforceMfaEnrollment(buildUserAccess(roles), true);
      expect(access.permissions).toEqual(['files.read', 'users.read']);
      expect(access.mfaEnrollmentRequired).toBe(false);
    });

    it('keeps the full permissions for privilege-containment checks', () => {
      // buildUserAccess (used by assertWithinOwnPrivileges) never hides permissions, so a
      // not-yet-enrolled administrator cannot be edited by someone with fewer rights.
      expect(buildUserAccess(roles).permissions).toEqual(['files.read', 'users.read']);
      expect(() =>
        assertWithinOwnPrivileges(
          { permissions: ['files.read'] },
          buildUserAccess(roles).permissions,
        ),
      ).toThrow(expect.objectContaining({ code: 'ACCESS_EXCEEDS_OWN_PRIVILEGES' }));
    });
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
