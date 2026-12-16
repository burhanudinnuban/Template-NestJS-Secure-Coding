import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import type { AppConfig } from '../../config/configuration.js';
import { IpAccessService } from './ip-access.service.js';
import type { IpWhitelistRepository } from './ip-whitelist.repository.js';

interface Row {
  id: string;
  cidr: string;
  expiresAt: Date | null;
}

function setup(options: { enabled?: boolean; master?: string[]; rows?: Row[] } = {}) {
  let rows: Row[] = options.rows ?? [];
  let version = '0';
  const config = {
    get: () => ({
      enabled: options.enabled ?? true,
      master: options.master ?? ['127.0.0.1', '::1'],
    }),
  } as unknown as ConfigService<AppConfig, true>;
  const repository = { findEffective: vi.fn(() => Promise.resolve(rows)) };
  const redis = {
    get: vi.fn(() => Promise.resolve(version)),
    incr: vi.fn(() => {
      version = String(Number(version) + 1);
      return Promise.resolve(Number(version));
    }),
  };
  const service = new IpAccessService(
    config,
    repository as unknown as IpWhitelistRepository,
    redis as unknown as Redis,
  );
  return {
    service,
    repository,
    redis,
    setRows: (next: Row[]) => {
      rows = next;
    },
    bumpVersion: () => {
      version = String(Number(version) + 1);
    },
  };
}

describe('IpAccessService', () => {
  beforeEach(() => {
    for (const level of ['log', 'warn', 'error'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
    }
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('allows master addresses without touching the database', async () => {
    const { service, repository } = setup();
    expect(await service.check('127.0.0.1')).toBe('master');
    expect(await service.check('::ffff:127.0.0.1')).toBe('master');
    expect(await service.check('::1')).toBe('master');
    expect(repository.findEffective).not.toHaveBeenCalled();
  });

  it('allows active database entries and denies everything else', async () => {
    const { service } = setup({ rows: [{ id: '1', cidr: '10.20.0.0/16', expiresAt: null }] });
    await service.onApplicationBootstrap();
    expect(await service.check('10.20.3.4')).toBe('database');
    expect(await service.check('10.21.0.1')).toBeNull();
  });

  it('denies missing or malformed client addresses', async () => {
    const { service } = setup();
    expect(await service.check(undefined)).toBeNull();
    expect(await service.check('')).toBeNull();
    expect(await service.check('127.0.0.1, 10.0.0.1')).toBeNull();
    expect(await service.check('localhost')).toBeNull();
  });

  it('allows everything when disabled', async () => {
    const { service } = setup({ enabled: false });
    expect(await service.check('198.51.100.1')).toBe('disabled');
    expect(service.isAllowedWith(null, [])).toBe(true);
  });

  it('stops matching an entry when it expires, without a reload', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-16T00:00:00Z') });
    const { service } = setup({
      rows: [{ id: '1', cidr: '203.0.113.7/32', expiresAt: new Date('2026-12-16T00:00:01Z') }],
    });
    await service.onApplicationBootstrap();
    expect(await service.check('203.0.113.7')).toBe('database');
    vi.setSystemTime(new Date('2026-12-16T00:00:01Z'));
    expect(await service.check('203.0.113.7')).toBeNull();
  });

  it('picks up changes made on another instance through the Redis version', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-16T00:00:00Z') });
    const { service, setRows, bumpVersion } = setup();
    await service.onApplicationBootstrap();
    expect(await service.check('198.51.100.9')).toBeNull();

    setRows([{ id: '1', cidr: '198.51.100.0/24', expiresAt: null }]);
    bumpVersion();
    vi.advanceTimersByTime(2_000);
    expect(await service.check('198.51.100.9')).toBe('database');
  });

  it('reloads immediately after a local change (invalidate)', async () => {
    const { service, setRows, redis } = setup();
    await service.onApplicationBootstrap();
    setRows([{ id: '1', cidr: '198.51.100.0/24', expiresAt: null }]);
    await service.invalidate();
    expect(redis.incr).toHaveBeenCalled();
    expect(await service.check('198.51.100.9')).toBe('database');
  });

  it('fails closed: keeps the last good list when the database fails', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-16T00:00:00Z') });
    const { service, repository } = setup({
      rows: [{ id: '1', cidr: '198.51.100.0/24', expiresAt: null }],
    });
    await service.onApplicationBootstrap();
    repository.findEffective.mockRejectedValue(new Error('db down'));
    vi.advanceTimersByTime(61_000);
    expect(await service.check('198.51.100.9')).toBe('database');
    expect(await service.check('192.0.2.1')).toBeNull();
  });

  it('fails closed: only the master list works when nothing could be loaded', async () => {
    const { service, repository } = setup();
    repository.findEffective.mockRejectedValue(new Error('db down'));
    await service.onApplicationBootstrap();
    expect(await service.check('198.51.100.9')).toBeNull();
    expect(await service.check('127.0.0.1')).toBe('master');
  });

  it('keeps working when Redis is down', async () => {
    const { service, redis } = setup({
      rows: [{ id: '1', cidr: '198.51.100.0/24', expiresAt: null }],
    });
    redis.get.mockRejectedValue(new Error('redis down'));
    await service.onApplicationBootstrap();
    expect(await service.check('198.51.100.9')).toBe('database');
  });

  it('evaluates hypothetical lists for the self-lockout check', () => {
    const { service } = setup();
    expect(service.isAllowedWith('127.0.0.1', [])).toBe(true);
    expect(service.isAllowedWith('10.0.0.1', [])).toBe(false);
    expect(service.isAllowedWith('10.0.0.1', [{ cidr: '10.0.0.0/8', expiresAt: null }])).toBe(true);
    expect(service.isAllowedWith(null, [{ cidr: '10.0.0.0/8', expiresAt: null }])).toBe(false);
  });

  it('detects networks already covered by the master list', () => {
    const { service } = setup({ master: ['10.0.0.0/8'] });
    expect(service.isCoveredByMaster({ version: 4, address: 0x0a140000n, prefix: 16 })).toBe(true);
    expect(service.isCoveredByMaster({ version: 4, address: 0x0b000000n, prefix: 8 })).toBe(false);
  });
});
