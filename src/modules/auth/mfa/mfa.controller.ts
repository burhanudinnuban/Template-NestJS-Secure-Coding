import { Body, Controller, Get, HttpCode, HttpStatus, Post, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, ReqMeta } from '../../../common/decorators/index.js';
import type { AuthenticatedUser } from '../../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../../common/interfaces/request-meta.interface.js';
import { ApiDataResponse } from '../../../common/swagger/api-response.decorators.js';
import { Authenticated } from '../../access-control/decorators/access-policy.decorator.js';
import { AuthService } from '../auth.service.js';
import { ConfirmMfaDto, MfaSetupDto, MfaStatusDto, RecoveryCodesDto } from '../dto/mfa.dto.js';
import { AuthCookieService } from '../services/auth-cookie.service.js';
import { MfaService } from './mfa.service.js';

const ONE_MINUTE_MS = 60_000;

/**
 * Two-factor authentication of the signed-in user (profile page).
 *
 * `@Authenticated()` on purpose: a user whose role requires MFA has NO permission until
 * enrolment, but must still be able to enrol.
 */
@ApiTags('Auth')
@ApiCookieAuth()
@ApiBearerAuth()
@Authenticated()
@Controller({ path: 'auth/mfa', version: '1' })
export class MfaController {
  constructor(
    private readonly mfa: MfaService,
    private readonly authService: AuthService,
    private readonly authCookies: AuthCookieService,
  ) {}

  @Get()
  @ApiDataResponse(MfaStatusDto)
  status(@CurrentUser() user: AuthenticatedUser): Promise<MfaStatusDto> {
    return this.mfa.status(user);
  }

  /** Step 1: new secret, shown as a QR code. Valid for 10 minutes. */
  @Throttle({ default: { limit: 10, ttl: ONE_MINUTE_MS } })
  @Post('setup')
  @HttpCode(HttpStatus.OK)
  @ApiDataResponse(MfaSetupDto)
  setup(@CurrentUser() user: AuthenticatedUser): Promise<MfaSetupDto> {
    return this.mfa.beginSetup(user);
  }

  /**
   * Step 2: confirm with the password and a code from the app. Every other session is
   * revoked (they were created without the second factor); this device gets a new one.
   */
  @Throttle({ default: { limit: 5, ttl: ONE_MINUTE_MS } })
  @Post('enable')
  @HttpCode(HttpStatus.OK)
  @ApiDataResponse(RecoveryCodesDto)
  async enable(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ConfirmMfaDto,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) response: unknown,
  ): Promise<RecoveryCodesDto> {
    const recoveryCodes = await this.mfa.enable(user, dto.code, dto.currentPassword, meta);
    const { tokens } = await this.authService.restartSessionsAfterMfaEnabled(user, meta);
    this.authCookies.setAuthCookies(response, tokens);
    return { recoveryCodes };
  }

  @Throttle({ default: { limit: 5, ttl: ONE_MINUTE_MS } })
  @Post('disable')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Two-factor authentication turned off' })
  async disable(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ConfirmMfaDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.mfa.disable(user, dto.code, dto.currentPassword, meta);
  }

  /** New recovery codes; the old ones stop working. */
  @Throttle({ default: { limit: 5, ttl: ONE_MINUTE_MS } })
  @Post('recovery-codes')
  @HttpCode(HttpStatus.OK)
  @ApiDataResponse(RecoveryCodesDto)
  async regenerateRecoveryCodes(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ConfirmMfaDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<RecoveryCodesDto> {
    return {
      recoveryCodes: await this.mfa.regenerateRecoveryCodes(
        user,
        dto.code,
        dto.currentPassword,
        meta,
      ),
    };
  }
}
