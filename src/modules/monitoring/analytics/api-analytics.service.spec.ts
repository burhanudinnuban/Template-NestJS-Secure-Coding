import type { ConfigService } from '@nestjs/config';
import type { Repository } from 'typeorm';
import type { AppConfig } from '../../../config/configuration.js';
import type { ApiRequestLog } from '../entities/api-request-log.entity.js';
import type { ApiRequestRecord } from '../monitoring.types.js';
import { ApiAnalyticsService, pickInterval } from './api-analytics.service.js';

function setup({ enabled = true, retentionDays = 30 } = {}) {
  const repository = {
    insert: vi.fn().mockResolvedValue({}),
    query: vi.fn().mockResolvedValue([[], 0]),
  };
  const config = { get: vi.fn().mockReturnValue({ enabled, retentionDays }) };
  const service = new ApiAnalyticsService(
    repository as unknown as Repository<ApiRequestLog>,
    config as unknown as ConfigService<AppConfig, true>,
  );
  return { service, repository };
}

const record = (statusCode = 200): ApiRequestRecord => ({
  at: new Date('2026-12-01T10:00:00Z'),
  method: 'GET',
  route: '/api/v1/users',
  statusCode,
  durationMs: 15,
  userId: null,
  ip: '10.0.0.1',
  requestId: 'req-1',
  errorCode: null,
});

describe('pickInterval', () => {
  const from = new Date('2026-12-01T00:00:00Z');

  it('uses hourly buckets up to two days and daily buckets beyond', () => {
    expect(pickInterval(from, new Date('2026-12-03T00:00:00Z'))).toBe('hour');
    expect(pickInterval(from, new Date('2026-12-03T00:00:01Z'))).toBe('day');
  });
});

describe('ApiAnalyticsService', () => {
  it('buffers requests and writes them in one insert', async () => {
    const { service, repository } = setup();

    service.track(record());
    service.track(record(404));
    expect(repository.insert).not.toHaveBeenCalled();

    await service.flush();

    expect(repository.insert).toHaveBeenCalledTimes(1);
    expect(repository.insert).toHaveBeenCalledWith([
      expect.objectContaining({ route: '/api/v1/users', statusCode: 200, ip: '10.0.0.1' }),
      expect.objectContaining({ statusCode: 404 }),
    ]);
    await service.flush();
    expect(repository.insert).toHaveBeenCalledTimes(1);
  });

  it('flushes on its own when a batch is full', async () => {
    const { service, repository } = setup();

    for (let index = 0; index < 500; index += 1) {
      service.track(record());
    }
    await service.flush();

    expect(repository.insert).toHaveBeenCalledTimes(1);
    expect((repository.insert.mock.calls[0] as [unknown[]])[0]).toHaveLength(500);
  });

  it('shares one write between concurrent flushes', async () => {
    const { service, repository } = setup();
    service.track(record());

    await Promise.all([service.flush(), service.flush()]);

    expect(repository.insert).toHaveBeenCalledTimes(1);
  });

  it('caps the buffer when the database cannot keep up', async () => {
    const { service, repository } = setup();
    let release: () => void = () => undefined;
    repository.insert.mockImplementationOnce(
      () => new Promise<void>((resolve) => (release = resolve)),
    );

    // The first full batch starts a (stuck) write; the next records stay in memory.
    for (let index = 0; index < 500 + 10_000 + 25; index += 1) {
      service.track(record());
    }
    release();
    await service.flush();
    await service.flush();

    const written = repository.insert.mock.calls.reduce(
      (sum, [rows]) => sum + (rows as unknown[]).length,
      0,
    );
    expect(written).toBe(500 + 10_000);
  });

  it('never throws when the database write fails', async () => {
    const { service, repository } = setup();
    repository.insert.mockRejectedValueOnce(new Error('db down'));
    service.track(record());

    await expect(service.flush()).resolves.toBeUndefined();
  });

  it('records nothing when disabled', async () => {
    const { service, repository } = setup({ enabled: false });

    service.track(record());
    await service.flush();

    expect(repository.insert).not.toHaveBeenCalled();
  });

  it('purges expired records in batches', async () => {
    const { service, repository } = setup({ retentionDays: 7 });
    repository.query.mockResolvedValueOnce([[], 5_000]).mockResolvedValueOnce([[], 12]);
    const retentionMs = 7 * 24 * 3600 * 1000;
    const before = Date.now();

    await expect(service.purgeExpired()).resolves.toBe(5_012);
    const after = Date.now();

    expect(repository.query).toHaveBeenCalledTimes(2);
    const [sql, [cutoff, limit]] = repository.query.mock.calls[0] as [string, [Date, number]];
    expect(sql).toContain('DELETE FROM "api_request_logs"');
    expect(limit).toBe(5_000);
    // The cutoff is "now minus the retention", taken while purgeExpired ran.
    expect(cutoff.getTime()).toBeGreaterThanOrEqual(before - retentionMs);
    expect(cutoff.getTime()).toBeLessThanOrEqual(after - retentionMs);
  });
});
