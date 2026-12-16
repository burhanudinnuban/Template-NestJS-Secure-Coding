import type { ExecutionContext } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import type { AppConfig } from '../../config/configuration.js';
import { AuditAction } from '../audit/audit-action.enum.js';
import { AuditRecordedEvent } from '../audit/audit.events.js';
import type { AuditEntry } from '../audit/audit.service.js';
import { formatSolution, solveChallenge } from './captcha.crypto.js';
import { CaptchaGuard } from './captcha.guard.js';
import {
  CAPTCHA_ESCALATION_FACTOR,
  CAPTCHA_ESCALATION_THRESHOLD,
  CAPTCHA_ESCALATION_WINDOW_SECONDS,
  CaptchaService,
} from './captcha.service.js';
import { FailedSignInListener } from './failed-sign-in.listener.js';

function setup({ enabled = true, maxNumber = 2_000 } = {}) {
  const used = new Set<string>();
  const multi = {
    incr: vi.fn().mockReturnThis(),
    expire: vi.fn().mockReturnThis(),
    exec: vi.fn().mockResolvedValue([]),
  };
  const redis = {
    // SET ... NX: only the first caller wins.
    set: vi.fn((key: string) => {
      if (used.has(key)) {
        return Promise.resolve(null);
      }
      used.add(key);
      return Promise.resolve('OK');
    }),
    get: vi.fn().mockResolvedValue(null),
    multi: vi.fn(() => multi),
  };
  const captchaConfig = { enabled, maxNumber, ttlSeconds: 300, keyMaterial: 'k'.repeat(40) };
  const config = { get: vi.fn(() => captchaConfig) } as unknown as ConfigService<AppConfig, true>;
  const service = new CaptchaService(config, redis as unknown as Redis);
  return { service, redis, multi };
}

async function solve(service: CaptchaService): Promise<string> {
  const challenge = await service.issue(null);
  return formatSolution(challenge, solveChallenge(challenge) ?? -1);
}

function contextWith(headers: Record<string, unknown>): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  } as unknown as ExecutionContext;
}

describe('CaptchaService', () => {
  it('accepts a solved challenge exactly once (no replay, no sharing)', async () => {
    const { service, redis } = setup();
    const solution = await solve(service);

    await expect(service.verify(solution)).resolves.toBe(true);
    await expect(service.verify(solution)).resolves.toBe(false);
    expect(redis.set).toHaveBeenCalledWith(
      expect.stringMatching(/^captcha:used:[0-9a-f]{32}$/),
      '1',
      'PX',
      expect.any(Number),
      'NX',
    );
  });

  it('rejects wrong or oversized solutions without touching Redis', async () => {
    const { service, redis } = setup();

    await expect(service.verify('v1.nope')).resolves.toBe(false);
    await expect(service.verify('x'.repeat(10_000))).resolves.toBe(false);
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('makes challenges harder for an IP with many recent failed sign-ins', async () => {
    const { service, redis } = setup({ maxNumber: 2_000 });

    redis.get.mockResolvedValueOnce(String(CAPTCHA_ESCALATION_THRESHOLD - 1));
    expect((await service.issue('203.0.113.7')).maxNumber).toBe(2_000);

    redis.get.mockResolvedValueOnce(String(CAPTCHA_ESCALATION_THRESHOLD));
    expect((await service.issue('203.0.113.7')).maxNumber).toBe(2_000 * CAPTCHA_ESCALATION_FACTOR);
    expect(redis.get).toHaveBeenLastCalledWith('captcha:failures:203.0.113.7');
  });

  it('counts failed sign-ins per IP in a sliding window', async () => {
    const { service, multi } = setup();

    await service.recordFailedSignIn('203.0.113.7');

    expect(multi.incr).toHaveBeenCalledWith('captcha:failures:203.0.113.7');
    expect(multi.expire).toHaveBeenCalledWith(
      'captcha:failures:203.0.113.7',
      CAPTCHA_ESCALATION_WINDOW_SECONDS,
    );
  });
});

describe('CaptchaGuard', () => {
  it('lets the request through with a valid solution', async () => {
    const { service } = setup();
    const guard = new CaptchaGuard(service);

    await expect(
      guard.canActivate(contextWith({ 'x-captcha': await solve(service) })),
    ).resolves.toBe(true);
  });

  it('requires the header', async () => {
    const guard = new CaptchaGuard(setup().service);

    await expect(guard.canActivate(contextWith({}))).rejects.toMatchObject({
      code: 'CAPTCHA_REQUIRED',
    });
    await expect(guard.canActivate(contextWith({ 'x-captcha': ['a', 'b'] }))).rejects.toMatchObject(
      { code: 'CAPTCHA_REQUIRED' },
    );
  });

  it('rejects invalid and reused solutions', async () => {
    const { service } = setup();
    const guard = new CaptchaGuard(service);
    const solution = await solve(service);
    await guard.canActivate(contextWith({ 'x-captcha': solution }));

    await expect(guard.canActivate(contextWith({ 'x-captcha': solution }))).rejects.toMatchObject({
      code: 'CAPTCHA_INVALID',
    });
    await expect(guard.canActivate(contextWith({ 'x-captcha': 'v1.x' }))).rejects.toMatchObject({
      code: 'CAPTCHA_INVALID',
    });
  });

  it('does nothing while the CAPTCHA is turned off', async () => {
    const guard = new CaptchaGuard(setup({ enabled: false }).service);

    await expect(guard.canActivate(contextWith({}))).resolves.toBe(true);
  });
});

describe('FailedSignInListener', () => {
  const event = (action: AuditAction, ip: string | null) =>
    new AuditRecordedEvent(
      { action, meta: { ip, userAgent: null, requestId: null } } as AuditEntry,
      new Date(),
    );

  it('counts failed sign-ins by IP only', async () => {
    const { service } = setup();
    const record = vi.spyOn(service, 'recordFailedSignIn').mockResolvedValue();
    const listener = new FailedSignInListener(service);

    await listener.handle(event(AuditAction.AUTH_LOGIN_FAILED, '203.0.113.7'));
    await listener.handle(event(AuditAction.AUTH_LOGIN_FAILED, null));
    await listener.handle(event(AuditAction.AUTH_LOGIN_SUCCESS, '203.0.113.7'));

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith('203.0.113.7');
  });

  it('never fails the audit pipeline when Redis is down', async () => {
    const { service } = setup();
    vi.spyOn(service, 'recordFailedSignIn').mockRejectedValue(new Error('redis down'));
    const listener = new FailedSignInListener(service);

    await expect(
      listener.handle(event(AuditAction.AUTH_LOGIN_FAILED, '203.0.113.7')),
    ).resolves.toBeUndefined();
  });
});
