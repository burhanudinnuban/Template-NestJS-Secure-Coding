import { ValidateBy, type ValidationOptions } from 'class-validator';
import { MENU_PATH_MAX_LENGTH } from './menu.constants.js';

/**
 * `/`, `/about`, `/work-orders/open` — lower-case kebab-case segments only.
 * A `-` or `/` must sit between two letters/digits (no `//`, `--`, `/-`, trailing `/`).
 * Single quantifier + look-arounds keep matching linear (no ReDoS).
 */
const INTERNAL_PATH = /^\/(?:[a-z0-9]|(?<=[a-z0-9])[-/](?=[a-z0-9]))*$/;

/**
 * Menu targets are entered by administrators and rendered as links for every user, so
 * they are strictly limited (stored XSS / phishing protection):
 *   - an internal path of the application, or
 *   - an absolute `https://` URL without credentials.
 * `javascript:`, `data:`, protocol-relative `//host`, `..` and query strings are rejected.
 * The frontend applies the same check again before rendering.
 */
export function isSafeMenuPath(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > MENU_PATH_MAX_LENGTH) {
    return false;
  }
  if (INTERNAL_PATH.test(value)) {
    return true;
  }
  return isSafeExternalUrl(value);
}

export function isExternalMenuPath(value: string): boolean {
  return value.startsWith('https://');
}

function isSafeExternalUrl(value: string): boolean {
  if (!value.startsWith('https://') || /[\s<>"'`\\]/.test(value)) {
    return false;
  }
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.length > 0 && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** class-validator decorator for `isSafeMenuPath`. */
export const IsMenuPath = (options?: ValidationOptions) =>
  ValidateBy({ name: 'isMenuPath', validator: { validate: isSafeMenuPath } }, options);
