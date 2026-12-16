export interface AuthCookieNames {
  /** Short-lived access token (JWT). */
  accessToken: string;
  /** Refresh token, only sent to the /auth routes. */
  refreshToken: string;
  /**
   * Non-secret flag ("1") with the same lifetime as the session. Lets the frontend decide
   * quickly whether to redirect to the login page. It grants NO access.
   */
  sessionHint: string;
  /** Two-factor sign-in step (password accepted, code pending). Only sent to /auth/login/mfa. */
  mfaChallenge: string;
}

/**
 * Names of the authentication cookies. All of them are `HttpOnly`, so JavaScript in the
 * browser can never read the tokens (protection against token theft via XSS).
 *
 * Over HTTPS (COOKIE_SECURE=true) the names get a prefix that the BROWSER enforces:
 *  - `__Host-`   Secure, Path=/ and no Domain: no other (sub)domain can set or overwrite
 *                the cookie, which blocks cookie injection / session fixation.
 *  - `__Secure-` Secure only: used when a Path or a Domain is required.
 */
export function authCookieNames(secure: boolean, domain?: string): AuthCookieNames {
  if (!secure) {
    return {
      accessToken: 'access_token',
      refreshToken: 'refresh_token',
      sessionHint: 'has_session',
      mfaChallenge: 'mfa_challenge',
    };
  }
  const rootPrefix = domain ? '__Secure-' : '__Host-';
  return {
    accessToken: `${rootPrefix}access_token`,
    refreshToken: '__Secure-refresh_token',
    sessionHint: `${rootPrefix}has_session`,
    mfaChallenge: '__Secure-mfa_challenge',
  };
}
