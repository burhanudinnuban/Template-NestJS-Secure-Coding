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
