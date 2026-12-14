import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { I18nService } from 'nestjs-i18n';
import { UserCreatedEvent, UserEvents } from '../../../modules/users/events/user.events.js';
import { NotificationService } from '../notification.service.js';

/**
 * Example of event-driven integration: the users module does not know that a
 * notification is sent — it only emits `user.created`.
 * The message is translated into the user's preferred language.
 */
@Injectable()
export class UserCreatedListener {
  constructor(
    private readonly notifications: NotificationService,
    private readonly i18n: I18nService,
  ) {}

  @OnEvent(UserEvents.CREATED)
  async handle(event: UserCreatedEvent): Promise<void> {
    const lang = event.language;
    await this.notifications.enqueue({
      type: 'user.welcome',
      recipient: event.email,
      subject: this.i18n.t('notification.welcome.subject', { lang }),
      body: this.i18n.t('notification.welcome.body', { lang, args: { name: event.fullName } }),
      data: { userId: event.userId },
    });
  }
}
