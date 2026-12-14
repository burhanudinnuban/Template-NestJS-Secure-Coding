import { type CookieSerializeOptions, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpAdapterHost } from '@nestjs/core';
import type { AppConfig } from '../../../config/configuration.js';
import { AUTH_COOKIES } from '../auth.constants.js';
import type { IssuedTokens } from '../interfaces/token-payload.interface.js';

/**
 * Writes the authentication cookies.
 *
 *  - HttpOnly: not readable by JavaScript (XSS cannot steal tokens).
 *  - Secure: only sent over HTTPS (COOKIE_SECURE=true, enforced in production).
 *  - SameSite: blocks cross-site sending (CSRF defense, together with the built-in
 *    Fetch-Metadata CSRF protection enabled in `setup-app.ts`).
 *  - The refresh token is scoped to the auth routes only (`Path=/api/v1/auth`).
 */
@Injectable()
export class AuthCookieService {
  private readonly cookieConfig: AppConfig['auth']['cookie'];
  private readonly refreshPath: string;

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    config: ConfigService<AppConfig, true>,
  ) {
    this.cookieConfig = config.get('auth.cookie', { infer: true });
    this.refreshPath = `/${config.get('app.globalPrefix', { infer: true })}/v1/auth`;
  }

  setAuthCookies(response: unknown, tokens: IssuedTokens): void {
    this.write(response, AUTH_COOKIES.ACCESS_TOKEN, tokens.accessToken, {
      path: '/',
      maxAge: tokens.accessTokenExpiresIn,
    });
    this.write(response, AUTH_COOKIES.REFRESH_TOKEN, tokens.refreshToken, {
      path: this.refreshPath,
      maxAge: tokens.refreshTokenExpiresIn,
      sameSite: 'strict',
    });
    this.write(response, AUTH_COOKIES.SESSION_HINT, '1', {
      path: '/',
      maxAge: tokens.refreshTokenExpiresIn,
    });
  }

  clearAuthCookies(response: unknown): void {
    this.clear(response, AUTH_COOKIES.ACCESS_TOKEN, { path: '/' });
    this.clear(response, AUTH_COOKIES.REFRESH_TOKEN, {
      path: this.refreshPath,
      sameSite: 'strict',
    });
    this.clear(response, AUTH_COOKIES.SESSION_HINT, { path: '/' });
  }

  private write(
    response: unknown,
    name: string,
    value: string,
    options: CookieSerializeOptions,
  ): void {
    const http = this.adapterHost.httpAdapter;
    if (!http.setCookie) {
      throw new Error('The HTTP adapter does not support cookies');
    }
    http.setCookie(response, name, value, this.withDefaults(options));
  }

  private clear(response: unknown, name: string, options: CookieSerializeOptions): void {
    const http = this.adapterHost.httpAdapter;
    if (!http.clearCookie) {
      throw new Error('The HTTP adapter does not support cookies');
    }
    http.clearCookie(response, name, this.withDefaults(options));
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
