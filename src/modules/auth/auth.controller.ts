import { Body, Controller, Cookies, Get, HttpCode, HttpStatus, Post, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, Public, ReqMeta } from '../../common/decorators/index.js';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import { ApiDataResponse } from '../../common/swagger/api-response.decorators.js';
import { UserResponseDto } from '../users/dto/user-response.dto.js';
import { AUTH_COOKIES } from './auth.constants.js';
import { AuthService } from './auth.service.js';
import { AuthSessionDto } from './dto/auth-session.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { AuthCookieService } from './services/auth-cookie.service.js';

const ONE_MINUTE_MS = 60_000;

@ApiTags('Auth')
@Controller({ path: 'auth', version: '1' })
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly authCookies: AuthCookieService,
  ) {}

  /** Strict per-IP rate limit on top of the per-account lockout. */
  @Public()
  @Throttle({ default: { limit: 10, ttl: ONE_MINUTE_MS } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiDataResponse(AuthSessionDto)
  async login(
    @Body() dto: LoginDto,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) response: unknown,
  ): Promise<AuthSessionDto> {
    const { user, tokens } = await this.authService.login(dto, meta);
    this.authCookies.setAuthCookies(response, tokens);
    return AuthSessionDto.from(user, tokens);
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: ONE_MINUTE_MS } })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiDataResponse(AuthSessionDto)
  async refresh(
    @Cookies(AUTH_COOKIES.REFRESH_TOKEN) refreshToken: string | undefined,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) response: unknown,
  ): Promise<AuthSessionDto> {
    try {
      const { user, tokens } = await this.authService.refresh(refreshToken, meta);
      this.authCookies.setAuthCookies(response, tokens);
      return AuthSessionDto.from(user, tokens);
    } catch (error) {
      // Remove stale cookies so the browser stops sending them.
      this.authCookies.clearAuthCookies(response);
      throw error;
    }
  }

  /** Public so the user can always log out, even with an expired access token. */
  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async logout(
    @Cookies(AUTH_COOKIES.REFRESH_TOKEN) refreshToken: string | undefined,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) response: unknown,
  ): Promise<void> {
    await this.authService.logout(refreshToken, meta);
    this.authCookies.clearAuthCookies(response);
  }

  @Get('me')
  @ApiCookieAuth()
  @ApiBearerAuth()
  @ApiDataResponse(UserResponseDto)
  async me(@CurrentUser() user: AuthenticatedUser): Promise<UserResponseDto> {
    return UserResponseDto.fromEntity(await this.authService.getProfile(user));
  }

  @Throttle({ default: { limit: 5, ttl: ONE_MINUTE_MS } })
  @Post('change-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiCookieAuth()
  @ApiBearerAuth()
  @ApiNoContentResponse({ description: 'Password changed. All sessions are revoked.' })
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChangePasswordDto,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) response: unknown,
  ): Promise<void> {
    await this.authService.changePassword(user, dto, meta);
    this.authCookies.clearAuthCookies(response);
  }
}
