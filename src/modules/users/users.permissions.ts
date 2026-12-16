/**
 * Permissions of the users module. Format: `<group>.<action>`.
 * Registered in `src/modules/access-control/permission-catalog.ts`; labels live in
 * `src/i18n/<lang>/permissions.json`.
 */
export const UserPermissions = {
  READ: 'users.read',
  CREATE: 'users.create',
  UPDATE: 'users.update',
  DELETE: 'users.delete',
} as const;
