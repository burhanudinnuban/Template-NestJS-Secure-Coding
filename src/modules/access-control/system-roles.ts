/**
 * Roles that always exist (created by the RBAC migration) and can never be deleted.
 *
 *  - ADMIN: has EVERY permission — including permissions added in future releases.
 *    Its permissions cannot be edited, so the application can never lose its
 *    administrators by accident.
 *  - USER: default role of new accounts. Its permissions can be edited.
 */
export const SystemRoles = {
  ADMIN: 'admin',
  USER: 'user',
} as const;
