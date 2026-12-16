import { Logger } from '@nestjs/common';
import { type DeliveryContext, NotificationChannel } from '../notification-channel.js';
import type { NotificationMessage } from '../notification.types.js';

/**
 * Development adapter: writes the notification to the log instead of sending it.
 *
 * The recipient is never logged (personal data). The body is only logged when
 * `logBody` is true — the module enables it in NODE_ENV=development ONLY, so developers
 * can follow links such as the password reset link without a mail server.
 */
export class LogNotificationChannel extends NotificationChannel {
  readonly name = 'log';
  private readonly logger = new Logger(LogNotificationChannel.name);

  constructor(private readonly logBody = false) {
    super();
  }

  send(message: NotificationMessage, context: DeliveryContext): Promise<void> {
    this.logger.log(`[notification:${message.type}] ${message.subject} (${context.eventId})`);
    if (this.logBody) {
      this.logger.warn(`[development only] body of ${context.eventId}:\n${message.body}`);
    }
    return Promise.resolve();
  }
}
