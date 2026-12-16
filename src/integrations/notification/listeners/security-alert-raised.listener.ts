import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';
import { I18nService } from 'nestjs-i18n';
import type { AppConfig } from '../../../config/configuration.js';
import {
  SecurityAlertEvents,
  SecurityAlertRaisedEvent,
} from '../../../modules/monitoring/alerts/security-alerts.service.js';
import { NotificationService } from '../notification.service.js';

/** High and critical alerts go to the security team (SECURITY_ALERT_RECIPIENT), if set. */
@Injectable()
export class SecurityAlertRaisedListener {
  private readonly recipient: string | null;
  private readonly language: string;

  constructor(
    private readonly notifications: NotificationService,
    private readonly i18n: I18nService,
    config: ConfigService<AppConfig, true>,
  ) {
    this.recipient = config.get('monitoring.alerts.recipient', { infer: true });
    this.language = config.get('app.defaultLanguage', { infer: true });
  }

  @OnEvent(SecurityAlertEvents.RAISED)
  async handle(event: SecurityAlertRaisedEvent): Promise<void> {
    if (!this.recipient || (event.severity !== 'high' && event.severity !== 'critical')) {
      return;
    }
    const args = {
      severity: event.severity.toUpperCase(),
      rule: event.rule,
      subject: `${event.subjectType} ${event.subject}`,
      id: event.alertId,
    };
    await this.notifications.enqueue({
      type: 'security.alert',
      recipient: this.recipient,
      subject: this.i18n.t('notification.securityAlert.subject', { lang: this.language, args }),
      body: this.i18n.t('notification.securityAlert.body', { lang: this.language, args }),
      data: { alertId: event.alertId, rule: event.rule, severity: event.severity },
    });
  }
}
