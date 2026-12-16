import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public, ReqMeta } from '../../common/decorators/index.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import { ApiDataResponse } from '../../common/swagger/api-response.decorators.js';
import { CaptchaChallengeDto } from './captcha.dto.js';
import { CaptchaService } from './captcha.service.js';

const ONE_MINUTE_MS = 60_000;

@ApiTags('Captcha')
@Public()
@Controller({ path: 'captcha', version: '1' })
export class CaptchaController {
  constructor(private readonly captcha: CaptchaService) {}

  /**
   * A new proof-of-work challenge. Find the integer n in [0, maxNumber] for which
   * SHA-256(salt + n) equals `challenge` (hex), then send
   * `X-Captcha: v1.<salt>.<expiresAt>.<n>.<signature>` to the protected endpoint.
   */
  @Throttle({ default: { limit: 30, ttl: ONE_MINUTE_MS } })
  @Get()
  @ApiDataResponse(CaptchaChallengeDto)
  async challenge(@ReqMeta() meta: RequestMeta): Promise<CaptchaChallengeDto> {
    if (!this.captcha.enabled) {
      return CaptchaChallengeDto.disabled();
    }
    return CaptchaChallengeDto.from(await this.captcha.issue(meta.ip));
  }
}
