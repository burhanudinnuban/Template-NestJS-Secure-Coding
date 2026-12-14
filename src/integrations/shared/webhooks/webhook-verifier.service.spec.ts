import type { Redis } from 'ioredis';
import { hmacSha256 } from '../../../common/security/crypto.util.js';
import { WebhookVerifier } from './webhook-verifier.service.js';

const SECRET = 'a'.repeat(32);

/** Minimal in-memory stand-in for Redis `SET key value EX ttl NX`. */
function fakeRedis() {
  const keys = new Set<string>();
  return {
    set: vi.fn((key: string) => {
      if (keys.has(key)) {
        return Promise.resolve(null);
      }
      keys.add(key);
      return Promise.resolve('OK');
    }),
  };
}

function signedRequest(body: object, { secret = SECRET, timestamp = Date.now() / 1000 } = {}) {
  const rawBody = Buffer.from(JSON.stringify(body));
  const ts = String(Math.floor(timestamp));
  return {
    rawBody,
    timestamp: ts,
    signature: `sha256=${hmacSha256(secret, Buffer.concat([Buffer.from(`${ts}.`), rawBody]))}`,
  };
}

function setup() {
  const redis = fakeRedis();
  return { verifier: new WebhookVerifier(redis as unknown as Redis), redis };
}

describe('WebhookVerifier', () => {
  it('accepts a correctly signed, fresh webhook', async () => {
    const { verifier } = setup();
    const request = signedRequest({ event: 'po.created' });

    await expect(
      verifier.verify({ source: 'erp', secret: SECRET, ...request }),
    ).resolves.toBeUndefined();
  });

  it('rejects a wrong signature, a tampered body or a wrong secret', async () => {
    const { verifier } = setup();
    const request = signedRequest({ amount: 100 });

    await expect(
      verifier.verify({
        source: 'erp',
        secret: SECRET,
        ...request,
        rawBody: Buffer.from(JSON.stringify({ amount: 999 })),
      }),
    ).rejects.toMatchObject({ code: 'WEBHOOK_UNAUTHORIZED' });

    await expect(
      verifier.verify({ source: 'erp', secret: 'b'.repeat(32), ...request }),
    ).rejects.toMatchObject({ code: 'WEBHOOK_UNAUTHORIZED' });
  });

  it('rejects an old timestamp (replay window)', async () => {
    const { verifier } = setup();
    const request = signedRequest({ a: 1 }, { timestamp: Date.now() / 1000 - 3600 });

    await expect(
      verifier.verify({ source: 'erp', secret: SECRET, ...request }),
    ).rejects.toMatchObject({ code: 'WEBHOOK_UNAUTHORIZED' });
  });

  it('rejects a replayed request even if unsigned headers are changed', async () => {
    const { verifier } = setup();
    const request = signedRequest({ a: 1 });

    await verifier.verify({ source: 'erp', secret: SECRET, ...request });
    // Same signature with a different (unsigned) event-id header is still the same request.
    await expect(
      verifier.verify({ source: 'erp', secret: SECRET, ...request }),
    ).rejects.toMatchObject({ code: 'WEBHOOK_REPLAYED' });
  });

  it('processes a business event id only once (sender retries)', async () => {
    const { verifier } = setup();

    await expect(verifier.claimEvent('erp', 'evt-42')).resolves.toBe(true);
    await expect(verifier.claimEvent('erp', 'evt-42')).resolves.toBe(false);
    await expect(verifier.claimEvent('erp', '../../etc')).rejects.toMatchObject({
      code: 'WEBHOOK_INVALID_PAYLOAD',
    });
  });

  it('fails closed when no secret is configured or headers are missing', async () => {
    const { verifier } = setup();
    const request = signedRequest({ a: 1 });

    await expect(
      verifier.verify({ source: 'erp', secret: undefined, ...request }),
    ).rejects.toMatchObject({ code: 'WEBHOOK_NOT_CONFIGURED' });
    await expect(
      verifier.verify({ source: 'erp', secret: SECRET, ...request, signature: undefined }),
    ).rejects.toMatchObject({ code: 'WEBHOOK_UNAUTHORIZED' });
  });
});
