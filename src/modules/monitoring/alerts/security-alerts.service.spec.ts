import type { EventEmitter2 } from '@nestjs/event-emitter';
import type { Repository } from 'typeorm';
import type { AuthenticatedUser } from '../../../common/interfaces/authenticated-user.interface.js';
import { AuditAction } from '../../audit/audit-action.enum.js';
import type { AuditService } from '../../audit/audit.service.js';
import { SecurityAlert } from '../entities/security-alert.entity.js';
import { DETECTION_RULES } from './detection-rules.js';
import {
  SecurityAlertEvents,
  SecurityAlertRaisedEvent,
  SecurityAlertsService,
} from './security-alerts.service.js';

const ALERT_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const USER_ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const meta = { ip: '10.0.0.1', userAgent: 'test', requestId: 'req-1' };
const actor = { id: 'admin-1' } as AuthenticatedUser;

function setup() {
  const repository = {
    query: vi.fn().mockResolvedValue([]),
    findOneBy: vi.fn().mockResolvedValue(null),
    save: vi.fn((alert: SecurityAlert) => Promise.resolve(alert)),
  };
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const events = { emitAsync: vi.fn().mockResolvedValue([]) };
  const service = new SecurityAlertsService(
    repository as unknown as Repository<SecurityAlert>,
    audit as unknown as AuditService,
    events as unknown as EventEmitter2,
  );
  return { service, repository, audit, events };
}

function alert(overrides: Partial<SecurityAlert> = {}): SecurityAlert {
  return Object.assign(new SecurityAlert(), {
    id: ALERT_ID,
    rule: DETECTION_RULES.bruteForce.id,
    severity: 'high',
    status: 'open',
    subjectType: 'ip',
    subject: '203.0.113.7',
    details: {},
    occurrences: 1,
    handledBy: null,
    handledAt: null,
    note: null,
    ...overrides,
  });
}

describe('SecurityAlertsService', () => {
  describe('raise', () => {
    it('announces a new alert', async () => {
      const { service, repository, events } = setup();
      repository.query.mockResolvedValueOnce([{ id: ALERT_ID, inserted: true }]);

      await service.raise(DETECTION_RULES.tokenReuse, USER_ID, { ip: '203.0.113.7' });

      const [sql, params] = repository.query.mock.calls[0] as [string, unknown[]];
      expect(sql).toContain('ON CONFLICT ("rule", "subject") WHERE "status" <> \'resolved\'');
      expect(params).toEqual([
        'auth.token-reuse',
        'critical',
        'user',
        USER_ID,
        JSON.stringify({ ip: '203.0.113.7' }),
      ]);
      expect(events.emitAsync).toHaveBeenCalledWith(
        SecurityAlertEvents.RAISED,
        new SecurityAlertRaisedEvent(ALERT_ID, 'auth.token-reuse', 'critical', 'user', USER_ID, {
          ip: '203.0.113.7',
        }),
      );
    });

    it('only counts a repeat of an alert that is still active', async () => {
      const { service, repository, events } = setup();
      repository.query.mockResolvedValueOnce([{ id: ALERT_ID, inserted: false }]);

      await service.raise(DETECTION_RULES.bruteForce, '203.0.113.7', {});

      expect(events.emitAsync).not.toHaveBeenCalled();
    });

    it('caps the subject at the column size', async () => {
      const { service, repository } = setup();

      await service.raise(DETECTION_RULES.notFound, 'x'.repeat(300), {});

      const [, params] = repository.query.mock.calls[0] as [string, unknown[]];
      expect(params[3]).toHaveLength(128);
    });
  });

  describe('updateStatus', () => {
    it('acknowledges an open alert and audits the change', async () => {
      const { service, repository, audit } = setup();
      repository.findOneBy.mockResolvedValueOnce(alert());

      const saved = await service.updateStatus(
        ALERT_ID,
        { status: 'acknowledged', note: 'Investigating' },
        actor,
        meta,
      );

      expect(saved).toMatchObject({
        status: 'acknowledged',
        handledBy: 'admin-1',
        note: 'Investigating',
      });
      expect(saved.handledAt).toBeInstanceOf(Date);
      expect(audit.record).toHaveBeenCalledWith({
        action: AuditAction.SECURITY_ALERT_UPDATED,
        actorId: 'admin-1',
        target: { type: 'security-alert', id: ALERT_ID },
        meta,
        metadata: { rule: 'auth.brute-force', from: 'open', to: 'acknowledged' },
      });
    });

    it('clears the note with an empty string and keeps it when omitted', async () => {
      const { service, repository } = setup();

      repository.findOneBy.mockResolvedValueOnce(alert({ note: 'old' }));
      await expect(
        service.updateStatus(ALERT_ID, { status: 'resolved', note: '' }, actor, meta),
      ).resolves.toMatchObject({ note: null });

      repository.findOneBy.mockResolvedValueOnce(alert({ note: 'old' }));
      await expect(
        service.updateStatus(ALERT_ID, { status: 'resolved' }, actor, meta),
      ).resolves.toMatchObject({ note: 'old' });
    });

    it('rejects unknown alerts', async () => {
      const { service } = setup();

      await expect(
        service.updateStatus(ALERT_ID, { status: 'resolved' }, actor, meta),
      ).rejects.toMatchObject({ code: 'SECURITY_ALERT_NOT_FOUND' });
    });

    it('never reopens or re-applies a status', async () => {
      const { service, repository, audit } = setup();

      repository.findOneBy.mockResolvedValueOnce(alert({ status: 'resolved' }));
      await expect(
        service.updateStatus(ALERT_ID, { status: 'acknowledged' }, actor, meta),
      ).rejects.toMatchObject({ code: 'SECURITY_ALERT_STATUS_UNCHANGED' });

      repository.findOneBy.mockResolvedValueOnce(alert({ status: 'acknowledged' }));
      await expect(
        service.updateStatus(ALERT_ID, { status: 'acknowledged' }, actor, meta),
      ).rejects.toMatchObject({ code: 'SECURITY_ALERT_STATUS_UNCHANGED' });

      expect(repository.save).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  it('summarises the active alerts', async () => {
    const { service, repository } = setup();
    repository.query.mockResolvedValueOnce([
      { severity: 'critical', status: 'open', total: 1 },
      { severity: 'high', status: 'open', total: 2 },
      { severity: 'high', status: 'acknowledged', total: 3 },
    ]);

    await expect(service.summary()).resolves.toEqual({
      active: 6,
      open: 3,
      bySeverity: { low: 0, medium: 0, high: 5, critical: 1 },
    });
  });

  describe('findUsers', () => {
    it('looks up user subjects and handlers only', async () => {
      const { service, repository } = setup();
      repository.query.mockResolvedValueOnce([
        { id: USER_ID, email: 'budi@example.com', full_name: 'Budi' },
      ]);

      const users = await service.findUsers([
        alert({ subjectType: 'user', subject: USER_ID }),
        alert({ subjectType: 'user', subject: 'not-a-uuid' }),
        alert({ subjectType: 'ip', subject: '203.0.113.7', handledBy: 'admin-1' }),
      ]);

      const [, params] = repository.query.mock.calls[0] as [string, [string[]]];
      expect(params[0].sort()).toEqual(['admin-1', USER_ID].sort());
      expect(users.get(USER_ID)).toEqual({ email: 'budi@example.com', fullName: 'Budi' });
    });

    it('skips the query when no user is referenced', async () => {
      const { service, repository } = setup();

      await expect(service.findUsers([alert()])).resolves.toEqual(new Map());
      expect(repository.query).not.toHaveBeenCalled();
    });
  });
});
