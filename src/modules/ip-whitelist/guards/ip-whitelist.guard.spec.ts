import { type ExecutionContext, Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SKIP_IP_WHITELIST_KEY } from '../../../common/decorators/skip-ip-whitelist.decorator.js';
import type { IpAccessService } from '../ip-access.service.js';
import { IpWhitelistGuard } from './ip-whitelist.guard.js';

function setup(options: { enabled?: boolean; allowed?: boolean; skip?: boolean } = {}) {
  const reflector = new Reflector();
  vi.spyOn(reflector, 'getAllAndOverride').mockImplementation((key: unknown) =>
    key === SKIP_IP_WHITELIST_KEY ? options.skip : undefined,
  );
  const ipAccess = {
    enabled: options.enabled ?? true,
    check: vi.fn(() => Promise.resolve(options.allowed ? 'database' : null)),
  };
  const guard = new IpWhitelistGuard(reflector, ipAccess as unknown as IpAccessService);
  const context = (ip: string | undefined) =>
    ({
      getType: () => 'http',
      getHandler: () => function handler() {},
      getClass: () => class TestController {},
      switchToHttp: () => ({
        getRequest: () => ({ ip, method: 'GET', url: '/api/v1/users?q=secret', id: 'req-1' }),
      }),
    }) as unknown as ExecutionContext;
  return { guard, ipAccess, context };
}

describe('IpWhitelistGuard', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  it('allows listed IPs', async () => {
    const { guard, context, ipAccess } = setup({ allowed: true });
    await expect(guard.canActivate(context('203.0.113.7'))).resolves.toBe(true);
    expect(ipAccess.check).toHaveBeenCalledWith('203.0.113.7');
  });

  it('rejects unlisted IPs with 403 IP_NOT_ALLOWED', async () => {
    const { guard, context } = setup({ allowed: false });
    await expect(guard.canActivate(context('198.51.100.1'))).rejects.toMatchObject({
      code: 'IP_NOT_ALLOWED',
      status: 403,
    });
  });

  it('rejects requests without a client IP', async () => {
    const { guard, context } = setup({ allowed: false });
    await expect(guard.canActivate(context(undefined))).rejects.toMatchObject({
      code: 'IP_NOT_ALLOWED',
    });
  });

  it('skips routes marked with @SkipIpWhitelist()', async () => {
    const { guard, context, ipAccess } = setup({ skip: true });
    await expect(guard.canActivate(context('198.51.100.1'))).resolves.toBe(true);
    expect(ipAccess.check).not.toHaveBeenCalled();
  });

  it('does nothing when the allow-list is disabled', async () => {
    const { guard, context, ipAccess } = setup({ enabled: false });
    await expect(guard.canActivate(context('198.51.100.1'))).resolves.toBe(true);
    expect(ipAccess.check).not.toHaveBeenCalled();
  });
});

describe('IpWhitelistGuard denial log', () => {
  it('logs at most one denial per IP per minute (no log flooding)', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { guard, context } = setup({ allowed: false });
    for (let i = 0; i < 5; i += 1) {
      await guard.canActivate(context('198.51.100.1')).catch(() => undefined);
    }
    await guard.canActivate(context('198.51.100.2')).catch(() => undefined);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0]?.[0]).toMatchObject({ path: '/api/v1/users', requestId: 'req-1' });
  });
});
