import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { AuditAction } from '#modules/audit/audit-action.enum.js';
import { AuditEvents, AuditRecordedEvent } from '#modules/audit/audit.events.js';
import { CaptchaService } from './captcha.service.js';

/** Counts failed sign-ins per IP: such IPs get harder challenges (see CaptchaService). */
@Injectable()
export class FailedSignInListener {
  private readonly logger = new Logger(FailedSignInListener.name);

  constructor(private readonly captcha: CaptchaService) {}

  @OnEvent(AuditEvents.RECORDED)
  async handle({ entry }: AuditRecordedEvent): Promise<void> {
    const ip = entry.meta?.ip;
    if (!this.captcha.enabled || entry.action !== AuditAction.AUTH_LOGIN_FAILED || !ip) {
      return;
    }
    try {
      await this.captcha.recordFailedSignIn(ip);
    } catch (error) {
      this.logger.error({ err: error }, 'Could not count the failed sign-in');
    }
  }
}
