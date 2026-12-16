import {
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';

/**
 * Proof-of-work CAPTCHA (stateless, self-hosted).
 *
 *   server:  number    = random in [0, maxNumber]
 *            challenge = SHA-256(salt + number)                      (hex)
 *            signature = HMAC-SHA256(key, "v1.salt.expiresAt.challenge")
 *   client:  tries 0, 1, 2 ... until SHA-256(salt + n) === challenge   (≈ maxNumber / 2 hashes)
 *   answer:  "v1.<salt>.<expiresAt>.<number>.<signature>"
 *
 * The server recomputes the challenge from salt + number and checks the signature, so it
 * stores nothing per challenge; single use is enforced separately (CaptchaService).
 * The salt and the expiry are covered by the signature: neither can be changed.
 */

export const CAPTCHA_ALGORITHM = 'SHA-256';

const VERSION = 'v1';
/** Strict format: anything else is rejected before any hashing. */
const SOLUTION_PATTERN = /^v1\.([0-9a-f]{32})\.(\d{10,15})\.(\d{1,9})\.([0-9a-f]{64})$/;
/** Longest valid solution (with margin) — longer headers are rejected outright. */
export const MAX_SOLUTION_LENGTH = 160;

export interface CaptchaChallenge {
  algorithm: typeof CAPTCHA_ALGORITHM;
  /** Hex SHA-256 of `salt + number`. */
  challenge: string;
  salt: string;
  /** The secret number is in [0, maxNumber]. */
  maxNumber: number;
  /** Unix time in milliseconds. */
  expiresAt: number;
  signature: string;
}

export type CaptchaCheck =
  | { valid: true; salt: string; expiresAt: number }
  | { valid: false; reason: 'malformed' | 'expired' | 'signature' };

/** The challenge-signing key, derived from the configured key material (purpose-bound). */
export function deriveCaptchaKey(keyMaterial: string): Buffer {
  return Buffer.from(hkdfSync('sha256', keyMaterial, '', 'captcha:challenge:v1', 32));
}

const sha256Hex = (value: string): string => createHash('sha256').update(value).digest('hex');

function sign(key: Buffer, salt: string, expiresAt: number, challenge: string): string {
  return createHmac('sha256', key)
    .update(`${VERSION}.${salt}.${expiresAt}.${challenge}`)
    .digest('hex');
}

export function createChallenge(
  key: Buffer,
  maxNumber: number,
  expiresAt: number,
): CaptchaChallenge {
  const salt = randomBytes(16).toString('hex');
  const number = randomInt(0, maxNumber + 1);
  const challenge = sha256Hex(`${salt}${number}`);
  return {
    algorithm: CAPTCHA_ALGORITHM,
    challenge,
    salt,
    maxNumber,
    expiresAt,
    signature: sign(key, salt, expiresAt, challenge),
  };
}

/** Checks format, expiry and that the number solves a challenge signed with `key`. */
export function checkSolution(key: Buffer, solution: string, now: number): CaptchaCheck {
  const match = SOLUTION_PATTERN.exec(solution);
  if (!match) {
    return { valid: false, reason: 'malformed' };
  }
  const [, salt = '', expiresAtText = '', number = '', signature = ''] = match;
  const expiresAt = Number(expiresAtText);
  if (expiresAt <= now) {
    return { valid: false, reason: 'expired' };
  }
  const expected = Buffer.from(sign(key, salt, expiresAt, sha256Hex(`${salt}${number}`)), 'hex');
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) {
    return { valid: false, reason: 'signature' };
  }
  return { valid: true, salt, expiresAt };
}

export function formatSolution(
  challenge: Pick<CaptchaChallenge, 'salt' | 'expiresAt' | 'signature'>,
  number: number,
): string {
  return `${VERSION}.${challenge.salt}.${challenge.expiresAt}.${number}.${challenge.signature}`;
}

/**
 * Finds the secret number, as a browser does. For tests and for server-side API clients
 * (scripts, integrations) that call a CAPTCHA-protected endpoint.
 */
export function solveChallenge(
  challenge: Pick<CaptchaChallenge, 'challenge' | 'salt' | 'maxNumber'>,
): number | null {
  for (let number = 0; number <= challenge.maxNumber; number++) {
    if (sha256Hex(`${challenge.salt}${number}`) === challenge.challenge) {
      return number;
    }
  }
  return null;
}
