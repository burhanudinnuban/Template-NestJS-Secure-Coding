/** The identity attached to `request.user` by `JwtAuthGuard`. */
export interface AuthenticatedUser {
  id: string;
  sessionId: string;
  /** Codes of the user's roles, e.g. `['admin']`. */
  roles: readonly string[];
  /**
   * Effective permissions (union of all roles), loaded on every request, so changes made
   * by an administrator apply immediately. Check them with `@RequirePermissions()` or,
   * for object-level rules inside a service, `user.permissions.includes(...)`.
   */
  permissions: readonly string[];
  /** A role of the user requires two-factor authentication. */
  mfaRequired?: boolean;
  /** Two-factor authentication is required but not set up: `permissions` is empty until then. */
  mfaEnrollmentRequired?: boolean;
}
