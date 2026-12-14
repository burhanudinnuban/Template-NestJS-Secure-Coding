/**
 * Password policy (OWASP ASVS V2.1). Used by DTO validation and by the seed script.
 * A max length protects the hashing function from very long inputs (DoS).
 */
export const PASSWORD_POLICY = {
  minLength: 12,
  minLowercase: 1,
  minUppercase: 1,
  minNumbers: 1,
  minSymbols: 1,
};

export const PASSWORD_MAX_LENGTH = 128;
