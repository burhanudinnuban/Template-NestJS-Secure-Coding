import { hmacSha256 } from '../../../common/security/crypto.util.js';
import type { HttpClientFactory } from '../../../infrastructure/http-client/http-client.factory.js';
import type { ResilientHttpClient } from '../../../infrastructure/http-client/resilient-http.client.js';
import { type DeliveryContext, NotificationChannel } from '../notification-channel.js';
import type { NotificationMessage } from '../notification.types.js';

/**
 * Sends notifications as signed JSON to a webhook (e.g. an internal notification
 * gateway, MS Teams/Slack relay, WhatsApp gateway...).
 *
 * Same signing scheme as the inbound `WebhookVerifier`, so the receiver can check:
 *   HMAC_SHA256(secret, `${x-webhook-timestamp}.${rawBody}`) == x-webhook-signature
 * reject old timestamps, and ignore an `id` (inside the signed body) it already processed.
 * The id is stable across retries.
 */
export class WebhookNotificationChannel extends NotificationChannel {
  readonly name = 'webhook';
  private readonly client: ResilientHttpClient;
  private readonly path: string;

  constructor(
    httpClientFactory: HttpClientFactory,
    webhookUrl: string,
    private readonly secret: string,
  ) {
    super();
    const url = new URL(webhookUrl);
    this.path = `${url.pathname}${url.search}`;
    this.client = httpClientFactory.create({
      name: 'notification-webhook',
      baseUrl: url.origin,
      timeoutMs: 5_000,
    });
  }

  async send(message: NotificationMessage, { eventId }: DeliveryContext): Promise<void> {
    const body = { id: eventId, ...message };
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = hmacSha256(this.secret, `${timestamp}.${JSON.stringify(body)}`);

    await this.client.post(this.path, {
      body,
      // Same id on every retry: safe to retry, and the receiver can de-duplicate.
      idempotencyKey: eventId,
      headers: {
        'x-webhook-timestamp': timestamp,
        'x-webhook-signature': `sha256=${signature}`,
      },
    });
  }
}
