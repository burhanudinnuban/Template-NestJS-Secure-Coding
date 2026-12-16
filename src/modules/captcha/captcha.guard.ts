import {
  applyDecorators,
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UseGuards,
} from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import type { Request } from 'express';
import { CaptchaErrors } from './captcha.errors.js';
import { CaptchaService } from './captcha.service.js';

/** Request header carrying the solved challenge. */
export const CAPTCHA_HEADER = 'x-captcha';

/**
 * Rejects the request unless it carries a valid, unused proof-of-work solution.
 * Runs after the global guards, so the rate limit still applies to failed attempts.
 */
@Injectable()
export class CaptchaGuard implements CanActivate {
  constructor(private readonly captcha: CaptchaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.captcha.enabled) {
      return true;
    }
    const solution = context.switchToHttp().getRequest<Request>().headers[CAPTCHA_HEADER];
    if (typeof solution !== 'string' || solution.length === 0) {
      throw CaptchaErrors.required();
    }
    if (!(await this.captcha.verify(solution))) {
      throw CaptchaErrors.invalid();
    }
    return true;
  }
}

/**
 * Protects an anonymous endpoint that attackers would automate (sign-in, password reset,
 * registration, contact forms...). The client gets a challenge from `GET /api/v1/captcha`,
 * solves it and sends `X-Captcha: v1.<salt>.<expiresAt>.<number>.<signature>`.
 */
export const RequireCaptcha = () =>
  applyDecorators(
    UseGuards(CaptchaGuard),
    ApiHeader({
      name: CAPTCHA_HEADER,
      required: false,
      description:
        'Solved proof-of-work challenge from GET /api/v1/captcha ' +
        '(v1.<salt>.<expiresAt>.<number>.<signature>). Required while CAPTCHA_ENABLED=true; ' +
        'each solution works once.',
    }),
  );
