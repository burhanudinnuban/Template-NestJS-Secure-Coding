import { QueryFailedError } from 'typeorm';

/**
 * Escapes `%`, `_` and `\` so user input is matched literally inside a LIKE/ILIKE pattern.
 * Always combine with parameter binding:
 *
 *   qb.andWhere('user.email ILIKE :search', { search: `%${escapeLikePattern(input)}%` })
 */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

/** Lower-cases and trims an e-mail address so lookups are consistent. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** PostgreSQL error codes handled explicitly (https://www.postgresql.org/docs/current/errcodes-appendix.html). */
export const PgErrorCode = {
  UNIQUE_VIOLATION: '23505',
  FOREIGN_KEY_VIOLATION: '23503',
} as const;

/**
 * True when a database call failed with the given PostgreSQL error code. Use it to turn
 * race conditions (two requests creating the same code at once) into clean business errors.
 */
export function isDatabaseError(
  error: unknown,
  code: (typeof PgErrorCode)[keyof typeof PgErrorCode],
): boolean {
  if (!(error instanceof QueryFailedError)) {
    return false;
  }
  const driverError: unknown = error.driverError;
  return (
    typeof driverError === 'object' &&
    driverError !== null &&
    'code' in driverError &&
    driverError.code === code
  );
}
