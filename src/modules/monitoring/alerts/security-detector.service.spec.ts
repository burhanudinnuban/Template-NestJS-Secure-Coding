import type { ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import type { AppConfig } from '#config/configuration.js';
import { AuditAction } from '#modules/audit/audit-action.enum.js';
import { AuditRecordedEvent } from '#modules/audit/audit.events.js';
import type { AuditEntry } from '#modules/audit/audit.service.js';
import type { ApiRequestRecord } from '../monitoring.types.js';
import { DETECTION_RULES, EVENT_RULE_COOLDOWN_SECONDS } from './detection-rules.js';
import type { SecurityAlertsService } from './security-alerts.service.js';
import { SecurityDetectorService } from './security-detector.service.js';

const IP = '203.0.113.7';
const USER_ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const META = { ip: IP, userAgent: 'test', requestId: 'req-1' };

function setup({ enabled = true } = {}) {
  const redis = {
    eval: vi.fn().mockResolvedValue(1),
    set: vi.fn().mockResolvedValue('OK'),
  };
  const alerts = { raise: vi.fn().mockResolvedValue(undefined) };
  const config = { get: vi.fn().mockReturnValue(enabled) };
  const service = new SecurityDetectorService(
    redis as unknown as Redis,
    alerts as unknown as SecurityAlertsService,
    config as unknown as ConfigService<AppConfig, true>,
  );
  return { service, redis, alerts };
}

const audited = (entry: AuditEntry) => new AuditRecordedEvent(entry, new Date());

const request = (overrides: Partial<ApiRequestRecord>): ApiRequestRecord => ({
  at: new Date(),
  method: 'GET',
  route: '/api/v1/users/:id',
  statusCode: 200,
  durationMs: 12,
  userId: null,
  ip: IP,
  requestId: 'req-1',
  errorCode: null,
  ...overrides,
});

/** onRequest does not wait for Redis: let the queued promises run. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('SecurityDetectorService', () => {
  it('raises a brute-force alert exactly once, when the threshold is reached', async () => {
    const { service, redis, alerts } = setup();
    const failedLogin = audited({ action: AuditAction.AUTH_LOGIN_FAILED, meta: META });

    for (const count of [9, 10, 11]) {
      redis.eval.mockResolvedValueOnce(count);
      await service.onAudit(failedLogin);
    }

    expect(redis.eval).toHaveBeenCalledWith(
      expect.any(String),
      1,
      `monitoring:detect:auth.brute-force:${IP}`,
      600,
    );
    expect(alerts.raise).toHaveBeenCalledTimes(1);
    expect(alerts.raise).toHaveBeenCalledWith(
      DETECTION_RULES.bruteForce,
      IP,
      expect.objectContaining({ count: 10, windowSeconds: 600, ip: IP }),
    );
  });

  it('detects password spraying by counting distinct accounts per address', async () => {
    const { service, redis, alerts } = setup();
    const failedLogin = audited({
      action: AuditAction.AUTH_LOGIN_FAILED,
      meta: META,
      metadata: { emailHash: 'hash-5' },
    });

    // A repeated account does not count again.
    redis.eval.mockResolvedValueOnce(1).mockResolvedValueOnce([0, 5]);
    await service.onAudit(failedLogin);
    expect(alerts.raise).not.toHaveBeenCalled();

    redis.eval.mockResolvedValueOnce(2).mockResolvedValueOnce([1, 5]);
    await service.onAudit(failedLogin);
    expect(redis.eval).toHaveBeenLastCalledWith(
      expect.any(String),
      1,
      `monitoring:detect:auth.password-spraying:${IP}`,
      'hash-5',
      600,
    );
    expect(alerts.raise).toHaveBeenCalledWith(
      DETECTION_RULES.passwordSpraying,
      IP,
      expect.objectContaining({ distinctAccounts: 5 }),
    );
  });

  it('ignores failed logins without a client address', async () => {
    const { service, redis, alerts } = setup();

    await service.onAudit(audited({ action: AuditAction.AUTH_LOGIN_FAILED }));

    expect(redis.eval).not.toHaveBeenCalled();
    expect(alerts.raise).not.toHaveBeenCalled();
  });

  it('raises event rules once per cooldown', async () => {
    const { service, redis, alerts } = setup();
    const reuse = audited({ action: AuditAction.AUTH_REFRESH_TOKEN_REUSED, actorId: USER_ID });

    await service.onAudit(reuse);
    redis.set.mockResolvedValueOnce(null);
    await service.onAudit(reuse);

    expect(redis.set).toHaveBeenCalledWith(
      `monitoring:detect:auth.token-reuse:${USER_ID}`,
      '1',
      'EX',
      EVENT_RULE_COOLDOWN_SECONDS,
      'NX',
    );
    expect(alerts.raise).toHaveBeenCalledTimes(1);
    expect(alerts.raise).toHaveBeenCalledWith(
      DETECTION_RULES.tokenReuse,
      USER_ID,
      expect.objectContaining({ action: AuditAction.AUTH_REFRESH_TOKEN_REUSED }),
    );
  });

  it('raises an alert when an upload contains malware', async () => {
    const { service, alerts } = setup();

    await service.onAudit(
      audited({
        action: AuditAction.FILE_MALWARE_DETECTED,
        actorId: USER_ID,
        metadata: { signature: 'Win.Test.EICAR_HDB-1' },
      }),
    );

    expect(alerts.raise).toHaveBeenCalledWith(
      DETECTION_RULES.malwareUpload,
      USER_ID,
      expect.objectContaining({ signature: 'Win.Test.EICAR_HDB-1' }),
    );
  });

  it('counts wrong MFA codes per user', async () => {
    const { service, redis, alerts } = setup();
    redis.eval.mockResolvedValueOnce(DETECTION_RULES.mfaBruteForce.threshold);

    await service.onAudit(audited({ action: AuditAction.AUTH_MFA_FAILED, actorId: USER_ID }));

    expect(alerts.raise).toHaveBeenCalledWith(
      DETECTION_RULES.mfaBruteForce,
      USER_ID,
      expect.any(Object),
    );
  });

  it('flags only the changes that widen privileges or touch security settings', async () => {
    const { service, alerts } = setup();

    await service.onAudit(
      audited({
        action: AuditAction.ROLE_UPDATED,
        actorId: USER_ID,
        metadata: { addedPermissions: [], removedPermissions: ['users.read'] },
      }),
    );
    await service.onAudit(audited({ action: AuditAction.USER_CREATED, actorId: USER_ID }));
    expect(alerts.raise).not.toHaveBeenCalled();

    await service.onAudit(
      audited({
        action: AuditAction.ROLE_UPDATED,
        actorId: USER_ID,
        target: { type: 'role', id: 'role-1' },
        metadata: { addedPermissions: ['users.delete'] },
      }),
    );
    await service.onAudit(audited({ action: AuditAction.IP_WHITELIST_CREATED, actorId: USER_ID }));

    expect(alerts.raise).toHaveBeenCalledTimes(2);
    expect(alerts.raise).toHaveBeenCalledWith(
      DETECTION_RULES.sensitiveChange,
      USER_ID,
      expect.objectContaining({ target: { type: 'role', id: 'role-1' } }),
    );
  });

  it.each([
    [
      'blocked address',
      { statusCode: 403, errorCode: 'IP_NOT_ALLOWED' },
      DETECTION_RULES.blockedIp,
      IP,
    ],
    [
      'access denied (user)',
      { statusCode: 403, userId: USER_ID },
      DETECTION_RULES.accessDenied,
      USER_ID,
    ],
    [
      'access denied (anonymous)',
      { statusCode: 403 },
      { ...DETECTION_RULES.accessDenied, subjectType: 'ip' },
      IP,
    ],
    ['not found', { statusCode: 404 }, DETECTION_RULES.notFound, IP],
    ['rate limited', { statusCode: 429 }, DETECTION_RULES.rateLimited, IP],
    ['server errors', { statusCode: 503 }, DETECTION_RULES.errorSpike, 'global'],
  ])('counts %s per subject', async (_name, overrides, rule, subject) => {
    const { service, redis, alerts } = setup();
    redis.eval.mockResolvedValueOnce(rule.threshold);

    service.onRequest(request(overrides));
    await settle();

    expect(alerts.raise).toHaveBeenCalledWith(
      rule,
      subject,
      expect.objectContaining({ route: 'GET /api/v1/users/:id' }),
    );
  });

  it('ignores successful requests', async () => {
    const { service, redis } = setup();

    service.onRequest(request({ statusCode: 200 }));
    service.onRequest(request({ statusCode: 401 }));
    await settle();

    expect(redis.eval).not.toHaveBeenCalled();
  });

  it('does nothing when disabled', async () => {
    const { service, redis } = setup({ enabled: false });

    service.onRequest(request({ statusCode: 500 }));
    await service.onAudit(audited({ action: AuditAction.AUTH_LOGIN_FAILED, meta: META }));
    await settle();

    expect(redis.eval).not.toHaveBeenCalled();
  });

  it('never lets a Redis failure reach the request or the audit writer', async () => {
    const { service, redis, alerts } = setup();
    redis.eval.mockRejectedValue(new Error('redis down'));

    expect(() => service.onRequest(request({ statusCode: 500 }))).not.toThrow();
    await expect(
      service.onAudit(audited({ action: AuditAction.AUTH_LOGIN_FAILED, meta: META })),
    ).resolves.toBeUndefined();
    await settle();

    expect(alerts.raise).not.toHaveBeenCalled();
  });
});
