import { type CookieSerializeOptions, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpAdapterHost } from '@nestjs/core';
import type { Request } from 'express';
import { getCookie } from '../../../common/http/request.utils.js';
import type { AppConfig } from '../../../config/configuration.js';
import { type AuthCookieNames, authCookieNames } from '../auth.constants.js';
import type { IssuedTokens } from '../interfaces/token-payload.interface.js';

/**
 * Reads and writes the authentication cookies.
 *
 *  - HttpOnly: not readable by JavaScript (XSS cannot steal tokens).
 *  - Secure + `__Host-` / `__Secure-` name prefix over HTTPS (COOKIE_SECURE=true,
 *    enforced in production): other subdomains cannot plant or overwrite them.
 *  - SameSite: blocks cross-site sending (CSRF defense, together with the built-in
 *    Fetch-Metadata CSRF protection enabled in `setup-app.ts`).
 *  - The refresh token is scoped to the auth routes only (`Path=/api/v1/auth`).
 */
@Injectable()
export class AuthCookieService {
  readonly names: AuthCookieNames;
  private readonly cookieConfig: AppConfig['auth']['cookie'];
  private readonly refreshPath: string;
  private readonly mfaChallengePath: string;

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    config: ConfigService<AppConfig, true>,
  ) {
    this.cookieConfig = config.get('auth.cookie', { infer: true });
    this.refreshPath = `/${config.get('app.globalPrefix', { infer: true })}/v1/auth`;
    this.mfaChallengePath = `${this.refreshPath}/login/mfa`;
    this.names = authCookieNames(this.cookieConfig.secure, this.cookieConfig.domain);
  }

  readAccessToken(request: Request): string | undefined {
    return getCookie(request, this.names.accessToken);
  }

  readRefreshToken(request: Request): string | undefined {
    return getCookie(request, this.names.refreshToken);
  }

  setAuthCookies(response: unknown, tokens: IssuedTokens): void {
    this.write(response, this.names.accessToken, tokens.accessToken, {
      path: '/',
      maxAge: tokens.accessTokenExpiresIn,
    });
    this.write(response, this.names.refreshToken, tokens.refreshToken, {
      path: this.refreshPath,
      maxAge: tokens.refreshTokenExpiresIn,
      sameSite: 'strict',
    });
    this.write(response, this.names.sessionHint, '1', {
      path: '/',
      maxAge: tokens.refreshTokenExpiresIn,
    });
  }

  readMfaChallenge(request: Request): string | undefined {
    return getCookie(request, this.names.mfaChallenge);
  }

  setMfaChallengeCookie(response: unknown, token: string, maxAgeSeconds: number): void {
    this.write(response, this.names.mfaChallenge, token, {
      path: this.mfaChallengePath,
      maxAge: maxAgeSeconds,
      sameSite: 'strict',
    });
  }

  clearMfaChallengeCookie(response: unknown): void {
    this.clear(response, this.names.mfaChallenge, {
      path: this.mfaChallengePath,
      sameSite: 'strict',
    });
  }

  clearAuthCookies(response: unknown): void {
    this.clear(response, this.names.accessToken, { path: '/' });
    this.clear(response, this.names.refreshToken, { path: this.refreshPath, sameSite: 'strict' });
    this.clear(response, this.names.sessionHint, { path: '/' });
  }

  private write(
    response: unknown,
    name: string,
    value: string,
    options: CookieSerializeOptions,
  ): void {
    this.adapterHost.httpAdapter.setCookie(response, name, value, this.withDefaults(options));
  }

  private clear(response: unknown, name: string, options: CookieSerializeOptions): void {
    this.adapterHost.httpAdapter.clearCookie(response, name, this.withDefaults(options));
  }

  private withDefaults(options: CookieSerializeOptions): CookieSerializeOptions {
    return {
      httpOnly: true,
      secure: this.cookieConfig.secure,
      sameSite: this.cookieConfig.sameSite,
      domain: this.cookieConfig.domain,
      ...options,
    };
  }
}
