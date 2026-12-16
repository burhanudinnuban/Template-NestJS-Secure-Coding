/**
 * Claims of the short-lived access token. Keep it minimal — JWTs are only signed, not
 * encrypted. Roles/permissions are deliberately NOT in the token: they are loaded on every
 * request (cached), so an administrator's change applies immediately.
 */
export interface AccessTokenPayload {
  sub: string; // user id
  sid: string; // session id
  typ: 'access';
}

/** Claims of the refresh token. `jti` changes on every refresh (rotation). */
export interface RefreshTokenPayload {
  sub: string;
  sid: string;
  jti: string;
  typ: 'refresh';
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresIn: number; // seconds
  refreshTokenExpiresIn: number; // seconds
}
