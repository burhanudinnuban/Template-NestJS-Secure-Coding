/**
 * Application roles (RBAC).
 * Keep this list small; for fine-grained rules prefer adding permissions per module.
 */
export enum Role {
  ADMIN = 'admin',
  USER = 'user',
}
