import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import {
  ApiAcceptedResponse,
  ApiBearerAuth,
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { CurrentUser, Public, ReqMeta } from '../../common/decorators/index.js';
import { AppException } from '../../common/exceptions/app.exception.js';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import { ApiDataResponse } from '../../common/swagger/api-response.decorators.js';
import { Authenticated } from '../access-control/decorators/access-policy.decorator.js';
import { RequireCaptcha } from '../captcha/captcha.guard.js';
import { UpdateProfileDto } from '../users/dto/update-profile.dto.js';
import { AuthService } from './auth.service.js';
import { AuthSessionDto } from './dto/auth-session.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { CurrentUserDto } from './dto/current-user.dto.js';
import { ForgotPasswordDto } from './dto/forgot-password.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { MfaChallengeDto, VerifyMfaLoginDto } from './dto/mfa.dto.js';
import { ResetPasswordDto } from './dto/reset-password.dto.js';
import { SessionResponseDto } from './dto/session-response.dto.js';
import { AuthCookieService } from './services/auth-cookie.service.js';

const ONE_MINUTE_MS = 60_000;

/**
 * Authentication and the signed-in user's own account.
 * Public routes have strict per-IP rate limits on top of the global limit.
 */
@ApiTags('Auth')
@Controller({ path: 'auth', version: '1' })
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly authCookies: AuthCookieService,
    private readonly adapterHost: HttpAdapterHost,
  ) {}

  // ---------- Sign in / out ----------

  /**
   * Strict per-IP rate limit and a proof-of-work CAPTCHA on top of the per-account lockout.
   *
   * 200 = signed in. 202 = password accepted but the account uses two-factor authentication:
   * the challenge is set as an HttpOnly cookie, send the code to `POST /auth/login/mfa`.
   */
  @Public()
  @Throttle({ default: { limit: 10, ttl: ONE_MINUTE_MS } })
  @RequireCaptcha()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiDataResponse(AuthSessionDto)
  @ApiDataResponse(MfaChallengeDto, {
    status: HttpStatus.ACCEPTED,
    description: 'Two-factor authentication: a code is required',
  })
  async login(
    @Body() dto: LoginDto,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) response: unknown,
  ): Promise<AuthSessionDto | MfaChallengeDto> {
    const result = await this.authService.login(dto, meta);
    if ('mfaRequired' in result) {
      this.authCookies.setMfaChallengeCookie(
        response,
        result.challengeToken,
        result.expiresInSeconds,
      );
      this.adapterHost.httpAdapter.status(response, HttpStatus.ACCEPTED);
      return MfaChallengeDto.from(result.expiresInSeconds);
    }
    this.authCookies.setAuthCookies(response, result.tokens);
    return AuthSessionDto.from(result.user, result.access, result.tokens);
  }

  /** Second sign-in step. Same per-IP limit as the password step; shares its account lockout. */
  @Public()
  @Throttle({ default: { limit: 10, ttl: ONE_MINUTE_MS } })
  @Post('login/mfa')
  @HttpCode(HttpStatus.OK)
  @ApiDataResponse(AuthSessionDto)
  async verifyMfa(
    @Body() dto: VerifyMfaLoginDto,
    @Req() request: Request,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) response: unknown,
  ): Promise<AuthSessionDto> {
    try {
      const { user, access, tokens } = await this.authService.verifyMfaLogin(
        this.authCookies.readMfaChallenge(request),
        dto.code,
        meta,
      );
      this.authCookies.clearMfaChallengeCookie(response);
      this.authCookies.setAuthCookies(response, tokens);
      return AuthSessionDto.from(user, access, tokens);
    } catch (error) {
      // A wrong code keeps the challenge (a few more tries); anything else ends it.
      if (!(error instanceof AppException && error.code === 'AUTH_MFA_INVALID_CODE')) {
        this.authCookies.clearMfaChallengeCookie(response);
      }
      throw error;
    }
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: ONE_MINUTE_MS } })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiDataResponse(AuthSessionDto)
  async refresh(
    @Req() request: Request,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) response: unknown,
  ): Promise<AuthSessionDto> {
    try {
      const { user, access, tokens } = await this.authService.refresh(
        this.authCookies.readRefreshToken(request),
        meta,
      );
      this.authCookies.setAuthCookies(response, tokens);
      return AuthSessionDto.from(user, access, tokens);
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
    @Req() request: Request,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) response: unknown,
  ): Promise<void> {
    await this.authService.logout(this.authCookies.readRefreshToken(request), meta);
    this.authCookies.clearAuthCookies(response);
  }

  @Authenticated()
  @Post('logout-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiCookieAuth()
  @ApiBearerAuth()
  @ApiNoContentResponse({ description: 'Every session of the user is revoked.' })
  async logoutAll(
    @CurrentUser() user: AuthenticatedUser,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) response: unknown,
  ): Promise<void> {
    await this.authService.logoutAll(user, meta);
    this.authCookies.clearAuthCookies(response);
  }

  // ---------- Own account ----------

  @Authenticated()
  @Get('me')
  @ApiCookieAuth()
  @ApiBearerAuth()
  @ApiDataResponse(CurrentUserDto)
  async me(@CurrentUser() user: AuthenticatedUser): Promise<CurrentUserDto> {
    return CurrentUserDto.from(await this.authService.getProfile(user), user);
  }

  @Authenticated()
  @Patch('me')
  @ApiCookieAuth()
  @ApiBearerAuth()
  @ApiDataResponse(CurrentUserDto)
  async updateMe(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProfileDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<CurrentUserDto> {
    return CurrentUserDto.from(await this.authService.updateProfile(user, dto, meta), user);
  }

  @Authenticated()
  @Get('sessions')
  @ApiCookieAuth()
  @ApiBearerAuth()
  @ApiDataResponse(SessionResponseDto, { isArray: true })
  async sessions(@CurrentUser() user: AuthenticatedUser): Promise<SessionResponseDto[]> {
    const sessions = await this.authService.listSessions(user);
    return sessions.map((session) => SessionResponseDto.from(session, user.sessionId));
  }

  @Authenticated()
  @Delete('sessions/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiCookieAuth()
  @ApiBearerAuth()
  @ApiNoContentResponse()
  async revokeSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) sessionId: string,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) response: unknown,
  ): Promise<void> {
    await this.authService.revokeSession(user, sessionId, meta);
    if (sessionId === user.sessionId) {
      this.authCookies.clearAuthCookies(response);
    }
  }

  @Authenticated()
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

  // ---------- Forgot / reset password ----------

  /**
   * Always answers 202 with the same body, whether or not the e-mail exists
   * (no user enumeration). If it does, a one-time link is sent to that address.
   */
  @Public()
  @Throttle({ default: { limit: 5, ttl: ONE_MINUTE_MS } })
  @RequireCaptcha()
  @Post('forgot-password')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiAcceptedResponse({ description: 'Request accepted (same answer for unknown e-mails).' })
  forgotPassword(@Body() dto: ForgotPasswordDto, @ReqMeta() meta: RequestMeta): void {
    this.authService.requestPasswordReset(dto.email, meta);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: ONE_MINUTE_MS } })
  @Post('reset-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Password changed. All sessions are revoked.' })
  async resetPassword(@Body() dto: ResetPasswordDto, @ReqMeta() meta: RequestMeta): Promise<void> {
    await this.authService.resetPassword(dto, meta);
  }
}
