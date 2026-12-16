import {
  base32Decode,
  base32Encode,
  buildOtpAuthUri,
  generateRecoveryCodes,
  generateTotpSecret,
  hotp,
  normalizeRecoveryCode,
  totpStep,
  verifyTotp,
} from './totp.js';

/** RFC 6238 appendix B: SHA-1 test key "12345678901234567890". */
const RFC_KEY = Buffer.from('12345678901234567890', 'ascii');
const RFC_SECRET = base32Encode(RFC_KEY);

describe('TOTP (RFC 6238)', () => {
  it.each([
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ])('matches the RFC test vector at T=%i', (seconds, expected) => {
    expect(hotp(RFC_KEY, totpStep(seconds * 1000), 8)).toBe(expected);
    // 6-digit codes are the last 6 digits of the same value.
    expect(hotp(RFC_KEY, totpStep(seconds * 1000))).toBe(expected.slice(-6));
  });

  it('round-trips base32 and generates 160-bit secrets', () => {
    expect(base32Decode(RFC_SECRET)).toEqual(RFC_KEY);
    expect(base32Decode(RFC_SECRET.toLowerCase())).toEqual(RFC_KEY);
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(secret)).toHaveLength(20);
    expect(() => base32Decode('not base32!')).toThrow();
  });

  it('accepts the current code and one step of clock drift, nothing further', () => {
    const now = 1_800_000_000_000;
    const step = totpStep(now);
    const code = (offset: number) => hotp(RFC_KEY, step + offset);

    expect(verifyTotp(RFC_SECRET, code(0), now)).toBe(step);
    expect(verifyTotp(RFC_SECRET, code(-1), now)).toBe(step - 1);
    expect(verifyTotp(RFC_SECRET, code(1), now)).toBe(step + 1);
    expect(verifyTotp(RFC_SECRET, code(2), now)).toBeNull();
    expect(verifyTotp(RFC_SECRET, code(-2), now)).toBeNull();
  });

  it('refuses a code that was already used (replay protection)', () => {
    const now = 1_800_000_000_000;
    const step = totpStep(now);
    const code = hotp(RFC_KEY, step);

    expect(verifyTotp(RFC_SECRET, code, now, step - 1)).toBe(step);
    expect(verifyTotp(RFC_SECRET, code, now, step)).toBeNull();
    // An older code cannot be used after a newer one.
    expect(verifyTotp(RFC_SECRET, hotp(RFC_KEY, step - 1), now, step)).toBeNull();
  });

  it.each(['', '12345', '1234567', 'abcdef', '12 3456', '١٢٣٤٥٦'])(
    'rejects a malformed code: %j',
    (code) => {
      expect(verifyTotp(RFC_SECRET, code, Date.now())).toBeNull();
    },
  );

  it('builds an otpauth URI with encoded label and parameters', () => {
    const uri = buildOtpAuthUri('Secure App', 'budi@example.co.id', 'ABC234');
    expect(uri).toBe(
      'otpauth://totp/Secure%20App:budi%40example.co.id?secret=ABC234&issuer=Secure%20App' +
        '&algorithm=SHA1&digits=6&period=30',
    );
  });
});

describe('recovery codes', () => {
  it('generates unique, well-formed codes', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    codes.forEach((code) => {
      expect(code).toMatch(/^[A-Z2-7]{5}-[A-Z2-7]{5}$/);
    });
  });

  it('normalizes user input and rejects anything else', () => {
    expect(normalizeRecoveryCode('abcde-fghij')).toBe('ABCDEFGHIJ');
    expect(normalizeRecoveryCode(' ABCDE FGHIJ ')).toBe('ABCDEFGHIJ');
    expect(normalizeRecoveryCode('ABCDE-FGHI')).toBeNull();
    expect(normalizeRecoveryCode('ABCDE-FGHI1')).toBeNull();
    expect(normalizeRecoveryCode('123456')).toBeNull();
  });
});
