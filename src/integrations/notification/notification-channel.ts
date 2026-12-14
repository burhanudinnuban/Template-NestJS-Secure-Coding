import type { NotificationMessage } from './notification.types.js';

export interface DeliveryContext {
  /**
   * Stable id of this notification. It stays the SAME across retries, so the receiving
   * system can ignore duplicates (idempotency).
   */
  eventId: string;
}

/**
 * PORT: how the application sends a notification, independent of the vendor.
 *
 * Adapters (in `./adapters`) implement it for a concrete channel: log, webhook,
 * e-mail (SMTP), WhatsApp gateway, MS Teams... The active adapter is chosen by
 * NOTIFICATION_DRIVER in `notification.module.ts`.
 */
export abstract class NotificationChannel {
  abstract readonly name: string;
  abstract send(message: NotificationMessage, context: DeliveryContext): Promise<void>;
}
