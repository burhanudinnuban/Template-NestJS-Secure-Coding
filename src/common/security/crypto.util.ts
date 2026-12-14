import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** Cryptographically secure random token (base64url). Never use Math.random() for security. */
export function generateSecureToken(byteLength = 32): string {
  return randomBytes(byteLength).toString('base64url');
}

export function sha256(input: string | Buffer): string {
  return createHash('sha256').update(input).digest('hex');
}

export function hmacSha256(secret: string, payload: string | Buffer): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

/** Constant-time string comparison — prevents timing attacks when comparing secrets/signatures. */
export function safeEqual(a: string, b: string): boolean {
  const bufferA = Buffer.from(a);
  const bufferB = Buffer.from(b);
  if (bufferA.length !== bufferB.length) {
    return false;
  }
  return timingSafeEqual(bufferA, bufferB);
}

/**
 * Verifies an HMAC-SHA256 signature, e.g. for inbound webhooks from a third party.
 * Accepts signatures in the form `sha256=<hex>` or `<hex>`.
 */
export function verifyHmacSignature(
  secret: string,
  payload: string | Buffer,
  signature: string,
): boolean {
  const expected = hmacSha256(secret, payload);
  const received = signature.startsWith('sha256=') ? signature.slice('sha256='.length) : signature;
  return safeEqual(expected, received);
}
