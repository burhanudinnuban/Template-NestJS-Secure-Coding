/**
 * Cookie names used for authentication. All of them are `HttpOnly`, so JavaScript in the
 * browser can never read the tokens (protection against token theft via XSS).
 */
export const AUTH_COOKIES = {
  ACCESS_TOKEN: 'access_token',
  REFRESH_TOKEN: 'refresh_token',
  /**
   * Non-secret flag ("1") with the same lifetime as the session. Lets the frontend
   * decide quickly whether to redirect to the login page. It grants NO access.
   */
  SESSION_HINT: 'has_session',
} as const;
