import type { Role } from '../../../common/enums/role.enum.js';

/** Claims of the short-lived access token. Keep it minimal — JWTs are only signed, not encrypted. */
export interface AccessTokenPayload {
  sub: string; // user id
  sid: string; // session id
  role: Role;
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
