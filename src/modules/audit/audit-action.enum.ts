/**
 * Security-relevant events that MUST be recorded (OWASP A09: Logging & Monitoring).
 * Add new actions here when your module performs sensitive operations.
 */
export enum AuditAction {
  AUTH_LOGIN_SUCCESS = 'auth.login.success',
  AUTH_LOGIN_FAILED = 'auth.login.failed',
  AUTH_LOGIN_LOCKED = 'auth.login.locked',
  AUTH_LOGOUT = 'auth.logout',
  AUTH_REFRESH_TOKEN_REUSED = 'auth.refresh-token.reused',
  AUTH_PASSWORD_CHANGED = 'auth.password.changed',
  AUTH_PASSWORD_RESET_REQUESTED = 'auth.password.reset-requested',
  AUTH_PASSWORD_RESET = 'auth.password.reset',
  AUTH_LOGOUT_ALL = 'auth.logout-all',
  AUTH_SESSION_REVOKED = 'auth.session.revoked',
  AUTH_PROFILE_UPDATED = 'auth.profile.updated',
  USER_CREATED = 'user.created',
  USER_UPDATED = 'user.updated',
  USER_DELETED = 'user.deleted',
  FILE_UPLOADED = 'file.uploaded',
  FILE_DOWNLOADED = 'file.downloaded',
  FILE_DELETED = 'file.deleted',
  ROLE_CREATED = 'role.created',
  ROLE_UPDATED = 'role.updated',
  ROLE_DELETED = 'role.deleted',
  MENU_CREATED = 'menu.created',
  MENU_UPDATED = 'menu.updated',
  MENU_DELETED = 'menu.deleted',
  IP_WHITELIST_CREATED = 'ip-whitelist.created',
  IP_WHITELIST_UPDATED = 'ip-whitelist.updated',
  IP_WHITELIST_DELETED = 'ip-whitelist.deleted',
  // <generator:audit-actions> (keep this marker: `npm run generate:module` inserts actions here)
}
