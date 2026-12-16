import { isSafeMenuPath } from './menu-path.js';

describe('isSafeMenuPath', () => {
  it.each(['/', '/about', '/work-orders', '/reports/monthly-2026', 'https://www.example.com/x'])(
    'accepts %s',
    (value) => {
      expect(isSafeMenuPath(value)).toBe(true);
    },
  );

  it.each([
    'javascript:alert(1)',
    'JAVASCRIPT:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    '//evil.example',
    '/\\evil.example',
    '/../admin',
    '/about?x=1',
    '/About',
    '/reports/',
    '/work--orders',
    '/-reports',
    '/reports//monthly',
    '/reports/-x',
    'about',
    'http://insecure.example',
    'https://user:pass@example.com',
    'https://example.com/"onmouseover="x',
    '',
    `/${'a'.repeat(600)}`,
  ])('rejects %s', (value) => {
    expect(isSafeMenuPath(value)).toBe(false);
  });

  it('rejects non-strings', () => {
    expect(isSafeMenuPath(42)).toBe(false);
    expect(isSafeMenuPath(null)).toBe(false);
  });
});
