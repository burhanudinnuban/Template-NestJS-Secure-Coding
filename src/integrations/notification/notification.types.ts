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
  /**
   * True when the body contains a secret (e.g. a password reset link): the queued job is
   * deleted right after delivery and the body is never written to the log.
   */
  sensitive?: boolean;
}
