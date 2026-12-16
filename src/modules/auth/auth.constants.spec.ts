import { authCookieNames } from './auth.constants.js';

describe('authCookieNames', () => {
  it('uses plain names over plain HTTP (local development)', () => {
    expect(authCookieNames(false)).toEqual({
      accessToken: 'access_token',
      refreshToken: 'refresh_token',
      sessionHint: 'has_session',
      mfaChallenge: 'mfa_challenge',
    });
  });

  it('uses browser-enforced prefixes over HTTPS', () => {
    expect(authCookieNames(true)).toEqual({
      accessToken: '__Host-access_token',
      refreshToken: '__Secure-refresh_token',
      sessionHint: '__Host-has_session',
      mfaChallenge: '__Secure-mfa_challenge',
    });
    // __Host- forbids the Domain attribute: fall back to __Secure- when a domain is set.
    expect(authCookieNames(true, 'example.com').accessToken).toBe('__Secure-access_token');
  });
});
