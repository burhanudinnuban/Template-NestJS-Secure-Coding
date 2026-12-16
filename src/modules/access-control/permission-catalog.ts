/**
 * PERMISSION CATALOG — every permission that exists in the application.
 *
 * Permissions are defined in CODE, next to the module that checks them
 * (`<module>.permissions.ts`), because the endpoints that enforce them are code.
 * ROLES — named groups of permissions — live in the database and are managed by
 * administrators at runtime (including custom roles).
 *
 * To add permissions for a new module (`npm run generate:module` does this for you):
 *   1. create `<module>.permissions.ts` with codes in the form `<group>.<action>`
 *   2. register the object below under its group name
 *   3. add labels to `src/i18n/<lang>/permissions.json`
 * Keep the `<generator:...>` markers.
 */
import { IntegrationPermissions } from '../../integrations/shared/integrations.permissions.js';
import { AuditPermissions } from '../audit/audit.permissions.js';
import { FilePermissions } from '../files/files.permissions.js';
import { IpWhitelistPermissions } from '../ip-whitelist/ip-whitelist.permissions.js';
import { MenuPermissions } from '../menus/menus.permissions.js';
import {
  AnalyticsPermissions,
  SecurityAlertPermissions,
} from '../monitoring/monitoring.permissions.js';
import { UserPermissions } from '../users/users.permissions.js';
import { RolePermissions } from './roles.permissions.js';
// <generator:permission-imports>

export const PERMISSION_GROUPS = {
  users: UserPermissions,
  roles: RolePermissions,
  menus: MenuPermissions,
  files: FilePermissions,
  audit: AuditPermissions,
  analytics: AnalyticsPermissions,
  'security-alerts': SecurityAlertPermissions,
  'ip-whitelist': IpWhitelistPermissions,
  integrations: IntegrationPermissions,
  // <generator:permission-groups>
} as const;

type Groups = typeof PERMISSION_GROUPS;

/** Union of every permission code, e.g. `'users.read' | 'roles.manage' | ...`. */
export type Permission = { [G in keyof Groups]: Groups[G][keyof Groups[G]] }[keyof Groups];

export type PermissionGroup = keyof Groups;

export const ALL_PERMISSIONS: readonly Permission[] = Object.values(PERMISSION_GROUPS).flatMap(
  (group) => Object.values(group) as Permission[],
);

const PERMISSION_SET: ReadonlySet<string> = new Set(ALL_PERMISSIONS);

/** Type guard: true when the value is a permission known by this version of the code. */
export function isPermission(value: string): value is Permission {
  return PERMISSION_SET.has(value);
}
