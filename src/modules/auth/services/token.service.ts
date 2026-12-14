import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { AppConfig } from '../../../config/configuration.js';
import type {
  AccessTokenPayload,
  RefreshTokenPayload,
} from '../interfaces/token-payload.interface.js';

const ALGORITHM = 'HS256';

/**
 * Signs and verifies JWTs.
 *  - Separate secrets for access and refresh tokens.
 *  - The algorithm is pinned on verification (prevents "alg" confusion attacks).
 *  - Issuer, audience and token type (`typ`) are always checked.
 */
@Injectable()
export class TokenService {
  private readonly auth: AppConfig['auth'];

  constructor(
    private readonly jwt: JwtService,
    config: ConfigService<AppConfig, true>,
  ) {
    this.auth = config.get('auth', { infer: true });
  }

  signAccessToken(payload: Omit<AccessTokenPayload, 'typ'>): Promise<string> {
    return this.jwt.signAsync(
      { ...payload, typ: 'access' },
      {
        secret: this.auth.accessSecret,
        expiresIn: this.auth.accessTtlSeconds,
        issuer: this.auth.issuer,
        audience: this.auth.audience,
        algorithm: ALGORITHM,
      },
    );
  }

  signRefreshToken(
    payload: Omit<RefreshTokenPayload, 'typ'>,
    expiresInSeconds: number,
  ): Promise<string> {
    return this.jwt.signAsync(
      { ...payload, typ: 'refresh' },
      {
        secret: this.auth.refreshSecret,
        expiresIn: expiresInSeconds,
        issuer: this.auth.issuer,
        audience: this.auth.audience,
        algorithm: ALGORITHM,
      },
    );
  }

  /** Returns the payload, or `null` when the token is invalid/expired/of the wrong type. */
  async verifyAccessToken(token: string): Promise<AccessTokenPayload | null> {
    const payload = await this.verify<AccessTokenPayload>(token, this.auth.accessSecret);
    return payload?.typ === 'access' ? payload : null;
  }

  async verifyRefreshToken(token: string): Promise<RefreshTokenPayload | null> {
    const payload = await this.verify<RefreshTokenPayload>(token, this.auth.refreshSecret);
    return payload?.typ === 'refresh' ? payload : null;
  }

  private async verify<T extends object>(token: string, secret: string): Promise<T | null> {
    try {
      return await this.jwt.verifyAsync<T>(token, {
        secret,
        algorithms: [ALGORITHM],
        issuer: this.auth.issuer,
        audience: this.auth.audience,
      });
    } catch {
      return null;
    }
  }
}
