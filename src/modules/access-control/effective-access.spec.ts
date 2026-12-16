import {
  assertWithinOwnPrivileges,
  buildUserAccess,
  effectivePermissionsOf,
  enforceMfaEnrollment,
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
      { code: 'user', permissions: ['files.read'] },
      { code: 'hr', permissions: ['users.read'], mfaRequired: true },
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
