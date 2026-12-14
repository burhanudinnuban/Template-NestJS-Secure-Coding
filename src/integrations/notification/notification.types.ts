export const NOTIFICATION_QUEUE = 'notifications';

export interface NotificationMessage {
  /** Machine-readable type, e.g. `user.welcome`. */
  type: string;
  /** Recipient address (e-mail, phone, chat id...) — depends on the channel. */
  recipient: string;
  subject: string;
  body: string;
  /** Extra non-sensitive data for the receiving system. */
  data?: Record<string, unknown>;
}
