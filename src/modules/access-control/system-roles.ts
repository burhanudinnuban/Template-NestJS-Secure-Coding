/**
 * Roles that always exist (created by the migrations) and can never be deleted.
 *
 *  - SUPERADMIN: has EVERY permission — including permissions added in future releases and
 *    the superadmin-only ones that change system configuration (roles, IP allow-list,
 *    integrations; see `SUPERADMIN_ONLY_PERMISSIONS`). Its permissions cannot be edited and
 *    two-factor authentication cannot be switched off for it.
 *  - ADMIN: runs the APPLICATION FLOW (users, menus, files by default). Its permissions can be
 *    edited by a superadmin, but never include a superadmin-only permission.
 *  - USER: default role of new accounts. Its permissions can be edited.
 */
export const SystemRoles = {
  SUPERADMIN: 'superadmin',
  ADMIN: 'admin',
  USER: 'user',
} as const;
