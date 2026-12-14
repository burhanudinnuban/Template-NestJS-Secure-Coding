import { Logger } from '@nestjs/common';
import { type DeliveryContext, NotificationChannel } from '../notification-channel.js';
import type { NotificationMessage } from '../notification.types.js';

/** Development adapter: writes the notification to the log instead of sending it. */
export class LogNotificationChannel extends NotificationChannel {
  readonly name = 'log';
  private readonly logger = new Logger(LogNotificationChannel.name);

  send(message: NotificationMessage, context: DeliveryContext): Promise<void> {
    // The recipient is not logged (personal data).
    this.logger.log(`[notification:${message.type}] ${message.subject} (${context.eventId})`);
    return Promise.resolve();
  }
}
