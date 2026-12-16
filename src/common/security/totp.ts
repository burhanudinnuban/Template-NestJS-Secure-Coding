import { createHmac, randomBytes } from 'node:crypto';
import { safeEqual } from './crypto.util.js';

/**
 * TOTP — time-based one-time passwords (RFC 6238, built on HOTP RFC 4226), compatible with
 * Google Authenticator, Microsoft Authenticator, Authy, 1Password, etc.
 *
 * HMAC-SHA1 is what RFC 6238 and every authenticator app use by default. HMAC-SHA1 is still
 * secure as a MAC (the SHA-1 collision attacks do not apply to HMAC).
 */

export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Accepted clock drift between server and phone: one step before and one after. */
export const TOTP_WINDOW = 1;
/** 160-bit secret, as recommended by RFC 4226. */
const SECRET_BYTES = 20;

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BASE32_PATTERN = /^[A-Z2-7]+$/;
const TOTP_CODE_PATTERN = /^\d{6}$/;

/** RFC 4648 base32 without padding (the format authenticator apps expect). */
export function base32Encode(data: Uint8Array): string {
  let output = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of data) {
    buffer = ((buffer << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET.charAt((buffer >>> (bits - 5)) & 31);
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET.charAt((buffer << (5 - bits)) & 31);
  }
  return output;
}

export function base32Decode(input: string): Buffer {
  const normalized = input.toUpperCase().replace(/[\s=]/g, '');
  if (!BASE32_PATTERN.test(normalized)) {
    throw new Error('Invalid base32 string');
  }
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of normalized) {
    buffer = ((buffer << 5) | BASE32_ALPHABET.indexOf(char)) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      bytes.push((buffer >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** New random secret, base32-encoded. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(SECRET_BYTES));
}

/** Time step (counter) for a moment in time. */
export function totpStep(nowMs: number): number {
  return Math.floor(nowMs / 1000 / TOTP_PERIOD_SECONDS);
}

/** HOTP value (RFC 4226) for a counter. */
export function hotp(key: Buffer, counter: number, digits = TOTP_DIGITS): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac('sha1', key).update(message).digest();
  const offset = hmac.readUInt8(hmac.length - 1) & 0x0f;
  const binary = hmac.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 10 ** digits).padStart(digits, '0');
}

export function isTotpCodeFormat(code: string): boolean {
  return TOTP_CODE_PATTERN.test(code);
}

/**
 * Checks a code against the current step ± TOTP_WINDOW and returns the matching step,
 * or `null`. Steps up to and including `lastUsedStep` are refused, so a code can never be
 * used twice (replay protection) — the caller must then store the returned step.
 */
export function verifyTotp(
  secret: string,
  code: string,
  nowMs: number,
  lastUsedStep: number | null = null,
): number | null {
  if (!isTotpCodeFormat(code)) {
    return null;
  }
  const key = base32Decode(secret);
  const current = totpStep(nowMs);
  let matched: number | null = null;
  // Every candidate is compared (constant time), so timing does not reveal which one matched.
  for (let step = current - TOTP_WINDOW; step <= current + TOTP_WINDOW; step++) {
    const usable = lastUsedStep === null || step > lastUsedStep;
    if (safeEqual(hotp(key, step), code) && usable && matched === null) {
      matched = step;
    }
  }
  return matched;
}

/**
 * `otpauth://` URI shown as a QR code during enrolment
 * (https://github.com/google/google-authenticator/wiki/Key-Uri-Format).
 */
export function buildOtpAuthUri(issuer: string, account: string, secret: string): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  // Percent-encoding (not URLSearchParams' `+` for spaces): some authenticator apps show a
  // literal `+` in the issuer otherwise.
  const params: [string, string][] = [
    ['secret', secret],
    ['issuer', issuer],
    ['algorithm', 'SHA1'],
    ['digits', String(TOTP_DIGITS)],
    ['period', String(TOTP_PERIOD_SECONDS)],
  ];
  const query = params.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
  return `otpauth://totp/${label}?${query}`;
}

// ---------- Recovery codes ----------

/** 10 base32 characters = 50 random bits each, shown as `ABCDE-FGHIJ`. */
const RECOVERY_CODE_LENGTH = 10;
export const RECOVERY_CODE_COUNT = 10;

export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  return Array.from({ length: count }, () => {
    const raw = base32Encode(randomBytes(7)).slice(0, RECOVERY_CODE_LENGTH);
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}

/** `abcde fghij` / `ABCDE-FGHIJ` -> `ABCDEFGHIJ`, or `null` if it cannot be a recovery code. */
export function normalizeRecoveryCode(input: string): string | null {
  const normalized = input.toUpperCase().replace(/[\s-]/g, '');
  return normalized.length === RECOVERY_CODE_LENGTH && BASE32_PATTERN.test(normalized)
    ? normalized
    : null;
}
