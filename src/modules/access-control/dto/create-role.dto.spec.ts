import { ROLE_CODE_PATTERN } from './create-role.dto.js';

describe('ROLE_CODE_PATTERN', () => {
  it.each(['user', 'site-manager', 'finance-2', 'a1-b2-c3'])('accepts %s', (code) => {
    expect(ROLE_CODE_PATTERN.test(code)).toBe(true);
  });

  it.each(['', 'Admin', '1st', '-x', 'x-', 'a--b', 'a_b', 'a b', 'a.b'])('rejects "%s"', (code) => {
    expect(ROLE_CODE_PATTERN.test(code)).toBe(false);
  });

  it('stays fast on hostile input (no catastrophic backtracking)', () => {
    const started = performance.now();
    ROLE_CODE_PATTERN.test(`${'a-'.repeat(50_000)}!`);
    expect(performance.now() - started).toBeLessThan(100);
  });
});
