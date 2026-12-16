import { type CallHandler, type ExecutionContext, Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { of } from 'rxjs';
import { Deprecated, DEPRECATION_KEY, resolveDeprecation } from './deprecated.decorator.js';
import { DeprecationInterceptor } from './deprecation.interceptor.js';

describe('resolveDeprecation', () => {
  it('builds RFC 9745 / RFC 8594 header values', () => {
    expect(
      resolveDeprecation({
        since: '2027-01-15',
        sunset: '2027-07-15',
        successor: '/api/v2/users/{id}',
      }),
    ).toEqual({
      deprecation: `@${Date.UTC(2027, 0, 15) / 1000}`,
      sunset: 'Thu, 15 Jul 2027 00:00:00 GMT',
      link: '</api/v2/users/{id}>; rel="successor-version"',
    });
  });

  it.each([
    [{ since: '2027-13-01', sunset: '2028-01-01' }, /since/],
    [{ since: '2027-02-30', sunset: '2028-01-01' }, /since/],
    [{ since: '2027-01-01', sunset: 'soon' }, /sunset/],
    [{ since: '2027-06-01', sunset: '2027-01-01' }, /after/],
    [{ since: '2027-01-01', sunset: '2027-06-01', successor: 'https://evil.example' }, /successor/],
    [
      { since: '2027-01-01', sunset: '2027-06-01', successor: '/x\r\nSet-Cookie: a=b' },
      /successor/,
    ],
  ])('rejects an invalid policy at startup: %j', (policy, message) => {
    expect(() => resolveDeprecation(policy)).toThrow(message);
  });
});

describe('DeprecationInterceptor', () => {
  class TestController {
    @Deprecated({ since: '2027-01-15', sunset: '2027-07-15', successor: '/api/v2/things' })
    oldHandler(): void {}

    currentHandler(): void {}
  }

  function run(handler: keyof TestController) {
    const headers = new Map<string, string>();
    const context = {
      getType: () => 'http',
      getHandler: () => TestController.prototype[handler],
      switchToHttp: () => ({
        getResponse: () => ({
          setHeader: (name: string, value: string) => headers.set(name, value),
        }),
        getRequest: () => ({ method: 'GET', route: { path: '/api/v1/things/:id' }, id: 'r1' }),
      }),
    } as unknown as ExecutionContext;
    const next: CallHandler = { handle: () => of('ok') };
    new DeprecationInterceptor(new Reflector()).intercept(context, next);
    return headers;
  }

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  it('adds Deprecation, Sunset and Link headers to deprecated handlers', () => {
    const headers = run('oldHandler');
    expect(headers.get('Deprecation')).toMatch(/^@\d+$/);
    expect(headers.get('Sunset')).toBe('Thu, 15 Jul 2027 00:00:00 GMT');
    expect(headers.get('Link')).toBe('</api/v2/things>; rel="successor-version"');
  });

  it('leaves other handlers untouched', () => {
    expect(run('currentHandler').size).toBe(0);
  });

  it('stores the metadata under DEPRECATION_KEY', () => {
    expect(Reflect.getMetadata(DEPRECATION_KEY, TestController.prototype.oldHandler)).toBeDefined();
  });
});
