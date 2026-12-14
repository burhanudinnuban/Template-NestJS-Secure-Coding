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
  USER_CREATED = 'user.created',
  USER_UPDATED = 'user.updated',
  USER_DELETED = 'user.deleted',
  FILE_UPLOADED = 'file.uploaded',
  FILE_DOWNLOADED = 'file.downloaded',
  FILE_DELETED = 'file.deleted',
  // <generator:audit-actions> (keep this marker: `npm run generate:module` inserts actions here)
}
