import {
  checkSolution,
  createChallenge,
  deriveCaptchaKey,
  formatSolution,
  MAX_SOLUTION_LENGTH,
  solveChallenge,
} from './captcha.crypto.js';

const KEY = deriveCaptchaKey('k'.repeat(40));
const NOW = 1_800_000_000_000;

function solved(maxNumber = 2_000, expiresAt = NOW + 60_000) {
  const challenge = createChallenge(KEY, maxNumber, expiresAt);
  const number = solveChallenge(challenge);
  if (number === null) {
    throw new Error('unsolvable');
  }
  return { challenge, number, solution: formatSolution(challenge, number) };
}

describe('proof-of-work CAPTCHA crypto', () => {
  it('derives a purpose-bound key (never the key material itself)', () => {
    expect(KEY).toHaveLength(32);
    expect(KEY.equals(Buffer.from('k'.repeat(40)).subarray(0, 32))).toBe(false);
    expect(deriveCaptchaKey('k'.repeat(40)).equals(KEY)).toBe(true);
  });

  it('issues random, bounded challenges', () => {
    const a = createChallenge(KEY, 1_000, NOW);
    const b = createChallenge(KEY, 1_000, NOW);

    expect(a).toMatchObject({ algorithm: 'SHA-256', maxNumber: 1_000, expiresAt: NOW });
    expect(a.salt).toMatch(/^[0-9a-f]{32}$/);
    expect(a.challenge).toMatch(/^[0-9a-f]{64}$/);
    expect(a.salt).not.toBe(b.salt);
    expect(solveChallenge(a)).toBeLessThanOrEqual(1_000);
  });

  it('accepts the correct solution', () => {
    const { challenge, solution } = solved();

    expect(checkSolution(KEY, solution, NOW)).toEqual({
      valid: true,
      salt: challenge.salt,
      expiresAt: challenge.expiresAt,
    });
    expect(solution.length).toBeLessThanOrEqual(MAX_SOLUTION_LENGTH);
  });

  it('rejects a wrong number', () => {
    const { challenge, number } = solved();
    const wrong = formatSolution(challenge, number + 1);

    expect(checkSolution(KEY, wrong, NOW)).toEqual({ valid: false, reason: 'signature' });
  });

  it('rejects an expired solution', () => {
    const { solution } = solved(2_000, NOW + 1_000);

    expect(checkSolution(KEY, solution, NOW + 1_000)).toEqual({ valid: false, reason: 'expired' });
  });

  it('rejects a solution whose expiry or salt was changed (covered by the signature)', () => {
    const { challenge, number } = solved(2_000, NOW + 1_000);

    const extended = formatSolution({ ...challenge, expiresAt: NOW + 999_999 }, number);
    expect(checkSolution(KEY, extended, NOW)).toEqual({ valid: false, reason: 'signature' });
  });

  it('rejects challenges signed with another key (forged challenges)', () => {
    const otherKey = deriveCaptchaKey('o'.repeat(40));
    const forged = createChallenge(otherKey, 10, NOW + 60_000);
    const solution = formatSolution(forged, solveChallenge(forged) ?? 0);

    expect(checkSolution(KEY, solution, NOW)).toEqual({ valid: false, reason: 'signature' });
  });

  it.each([
    '',
    'v1',
    'v2.0123456789abcdef0123456789abcdef.1800000060000.1.' + 'a'.repeat(64),
    'v1.0123456789ABCDEF0123456789ABCDEF.1800000060000.1.' + 'a'.repeat(64),
    'v1.0123456789abcdef0123456789abcdef.1800000060000.-1.' + 'a'.repeat(64),
    'v1.0123456789abcdef0123456789abcdef.1800000060000.1.' + 'a'.repeat(63),
    'v1.0123456789abcdef0123456789abcdef.1800000060000.1.' + 'a'.repeat(64) + '.x',
    'v1.0123456789abcdef0123456789abcdef.1800000060000.1234567890.' + 'a'.repeat(64),
  ])('rejects malformed solutions (%#)', (solution) => {
    expect(checkSolution(KEY, solution, NOW)).toEqual({ valid: false, reason: 'malformed' });
  });
});
