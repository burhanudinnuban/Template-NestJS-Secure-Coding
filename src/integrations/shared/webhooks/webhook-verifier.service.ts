import { Injectable, Logger } from '@nestjs/common';
import { Redis } from 'ioredis';
import { sha256, verifyHmacSignature } from '../../../common/security/crypto.util.js';
import { InjectRedis } from '../../../infrastructure/redis/redis.constants.js';
import { WebhookErrors } from './webhook.errors.js';

export interface WebhookVerificationInput {
  /** Integration name — used in replay keys and logs. */
  source: string;
  /** Shared secret agreed with the sender. `undefined` = webhook disabled (fail closed). */
  secret: string | undefined;
  /** Exact bytes received (requires `rawBody: true`, see main.ts). */
  rawBody: Buffer | undefined;
  /** Header value: `sha256=<hex>` or `<hex>`. */
  signature: string | undefined;
  /** Header value: UNIX time in seconds when the sender signed the request. */
  timestamp: string | undefined;
  /** Maximum clock difference accepted. Default: 300s. */
  toleranceSeconds?: number;
}

const SIGNATURE_PATTERN = /^(sha256=)?[a-f0-9]{64}$/i;
const EVENT_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const PROCESSED_EVENT_TTL_SECONDS = 7 * 24 * 60 * 60;

/**
 * Verifies an inbound webhook from a third party BEFORE its payload is trusted:
 *
 *  1. Signature   HMAC-SHA256(secret, `${timestamp}.${rawBody}`), compared in constant time.
 *  2. Freshness   the timestamp must be within ±toleranceSeconds (limits the replay window).
 *  3. No replay   the same signed request is accepted only once (Redis SET NX on the
 *                 signature — which covers timestamp AND body, so it cannot be altered).
 *
 * After verification, call `claimEvent()` with the event id taken from the SIGNED body to
 * process every business event once, even when the sender retries it with a new signature.
 * Unsigned headers (e.g. `x-webhook-id`) are never used for security decisions.
 *
 * Every failure is reported with the same vague error so attackers learn nothing.
 * Outbound webhooks of this app (`WebhookNotificationChannel`) use the same scheme.
 */
@Injectable()
export class WebhookVerifier {
  private readonly logger = new Logger(WebhookVerifier.name);

  constructor(@InjectRedis() private readonly redis: Redis) {}

  async verify(input: WebhookVerificationInput): Promise<void> {
    if (!input.secret) {
      throw WebhookErrors.notConfigured();
    }

    const tolerance = input.toleranceSeconds ?? 300;
    const { rawBody, signature, timestamp } = input;
    if (!rawBody || !signature || !timestamp || !SIGNATURE_PATTERN.test(signature)) {
      return this.reject(input.source, 'missing or malformed signature headers');
    }

    const sentAt = Number(timestamp);
    if (!Number.isInteger(sentAt) || Math.abs(Date.now() / 1000 - sentAt) > tolerance) {
      return this.reject(input.source, 'timestamp outside the tolerance window');
    }

    const signedPayload = Buffer.concat([Buffer.from(`${timestamp}.`), rawBody]);
    if (!verifyHmacSignature(input.secret, signedPayload, signature)) {
      return this.reject(input.source, 'signature mismatch');
    }

    // Remember the signature for twice the tolerance window: any replay is caught.
    const fingerprint = sha256(signature.toLowerCase().replace(/^sha256=/, ''));
    const stored = await this.redis.set(
      `webhook:seen:${input.source}:${fingerprint}`,
      '1',
      'EX',
      tolerance * 2,
      'NX',
    );
    if (stored !== 'OK') {
      this.logger.warn(`[${input.source}] replayed webhook rejected`);
      throw WebhookErrors.replayed();
    }
  }

  /**
   * Idempotency for business events. Pass the event id from the VERIFIED and validated body.
   * Returns `false` when the event was already processed — acknowledge it (2xx) without
   * processing it again, so the sender stops retrying.
   */
  async claimEvent(source: string, eventId: string): Promise<boolean> {
    if (!EVENT_ID_PATTERN.test(eventId)) {
      throw WebhookErrors.invalidPayload();
    }
    const stored = await this.redis.set(
      `webhook:event:${source}:${sha256(eventId)}`,
      '1',
      'EX',
      PROCESSED_EVENT_TTL_SECONDS,
      'NX',
    );
    return stored === 'OK';
  }

  private reject(source: string, reason: string): never {
    // The reason is logged for operators, but not returned to the caller.
    this.logger.warn(`[${source}] webhook rejected: ${reason}`);
    throw WebhookErrors.unauthorized();
  }
}
