import { Global, Module } from '@nestjs/common';
import { CaptchaController } from './captcha.controller.js';
import { CaptchaGuard } from './captcha.guard.js';
import { CaptchaService } from './captcha.service.js';
import { FailedSignInListener } from './failed-sign-in.listener.js';

/**
 * Self-hosted proof-of-work CAPTCHA. Global so that any module can protect an endpoint
 * with `@RequireCaptcha()`.
 */
@Global()
@Module({
  controllers: [CaptchaController],
  providers: [CaptchaService, CaptchaGuard, FailedSignInListener],
  exports: [CaptchaService, CaptchaGuard],
})
export class CaptchaModule {}
