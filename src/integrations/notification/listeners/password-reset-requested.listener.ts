import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import { I18nService } from 'nestjs-i18n';
import type { AppConfig } from '../../../config/configuration.js';
import { AuthEvents, PasswordResetRequestedEvent } from '../../../modules/auth/auth.events.js';
import { NotificationService } from '../notification.service.js';

/**
 * Sends the password reset link. The token travels in the URL FRAGMENT (`#token=...`):
 * browsers never send fragments to servers or in the Referer header, so the token does not
 * end up in proxy/web-server logs.
 */
@Injectable()
export class PasswordResetRequestedListener {
  private readonly frontendUrl: string;

  constructor(
    private readonly notifications: NotificationService,
    private readonly i18n: I18nService,
    config: ConfigService<AppConfig, true>,
  ) {
    this.frontendUrl = config.get('app.frontendUrl', { infer: true });
  }

  @OnEvent(AuthEvents.PASSWORD_RESET_REQUESTED, { suppressErrors: false })
  async handle(event: PasswordResetRequestedEvent): Promise<void> {
    const lang = event.language;
    const link = `${this.frontendUrl}/${encodeURIComponent(lang)}/reset-password#token=${event.token}`;
    await this.notifications.enqueue({
      type: 'auth.password-reset',
      recipient: event.email,
      subject: this.i18n.t('notification.passwordReset.subject', { lang }),
      body: this.i18n.t('notification.passwordReset.body', {
        lang,
        args: { name: event.fullName, link, minutes: event.expiresInMinutes },
      }),
      data: { userId: event.userId },
      sensitive: true,
    });
  }
}
