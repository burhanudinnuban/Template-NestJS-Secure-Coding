import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PaginatedResult } from '../../../common/dto/paginated-result.js';
import type { AuthenticatedUser } from '../../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../../common/interfaces/request-meta.interface.js';
import { AuditAction } from '../../audit/audit-action.enum.js';
import { AuditService } from '../../audit/audit.service.js';
import type { QuerySecurityAlertsDto } from '../dto/security-alert.dto.js';
import {
  ALERT_SEVERITIES,
  type AlertSeverity,
  type AlertSubjectType,
  SecurityAlert,
} from '../entities/security-alert.entity.js';
import { MonitoringErrors } from '../monitoring.errors.js';
import type { DetectionRule } from './detection-rules.js';

export const SecurityAlertEvents = {
  /** A NEW alert (not a repeat of an open one). */
  RAISED: 'security-alert.raised',
} as const;

export class SecurityAlertRaisedEvent {
  constructor(
    readonly alertId: string,
    readonly rule: string,
    readonly severity: AlertSeverity,
    readonly subjectType: AlertSubjectType,
    readonly subject: string,
    readonly details: Record<string, unknown>,
  ) {}
}

export interface AlertSummary {
  /** Alerts not resolved yet (open + acknowledged). */
  active: number;
  open: number;
  bySeverity: Record<AlertSeverity, number>;
}

@Injectable()
export class SecurityAlertsService {
  private readonly logger = new Logger(SecurityAlertsService.name);

  constructor(
    @InjectRepository(SecurityAlert) private readonly repository: Repository<SecurityAlert>,
    private readonly audit: AuditService,
    private readonly events: EventEmitter2,
  ) {}

  /**
   * Creates an alert, or — while one for the same rule and subject is not resolved — counts
   * one more occurrence. Atomic (partial unique index + ON CONFLICT): parallel detections on
   * several instances never create duplicates.
   */
  async raise(
    rule: DetectionRule,
    subject: string,
    details: Record<string, unknown>,
  ): Promise<void> {
    const rows: { id: string; inserted: boolean }[] = await this.repository.query(
      `INSERT INTO "security_alerts"
         ("rule", "severity", "status", "subject_type", "subject", "details", "occurrences",
          "first_seen_at", "last_seen_at")
       VALUES ($1, $2, 'open', $3, $4, $5, 1, now(), now())
       ON CONFLICT ("rule", "subject") WHERE "status" <> 'resolved'
       DO UPDATE SET "occurrences" = "security_alerts"."occurrences" + 1,
                     "last_seen_at" = now(), "updated_at" = now(), "details" = EXCLUDED."details"
       RETURNING "id", (xmax = 0) AS "inserted"`,
      [rule.id, rule.severity, rule.subjectType, subject.slice(0, 128), JSON.stringify(details)],
    );
    const row = rows.at(0);
    if (!row?.inserted) {
      return;
    }
    // Structured warning: picked up by the log pipeline / SIEM.
    this.logger.warn(
      {
        securityAlert: {
          id: row.id,
          rule: rule.id,
          severity: rule.severity,
          subject,
          details,
        },
      },
      `Security alert: ${rule.id}`,
    );
    await this.events.emitAsync(
      SecurityAlertEvents.RAISED,
      new SecurityAlertRaisedEvent(
        row.id,
        rule.id,
        rule.severity,
        rule.subjectType,
        subject,
        details,
      ),
    );
  }

  async list(query: QuerySecurityAlertsDto): Promise<PaginatedResult<SecurityAlert>> {
    const qb = this.repository
      .createQueryBuilder('alert')
      .orderBy('alert.lastSeenAt', 'DESC')
      .skip(query.skip)
      .take(query.limit);
    if (query.status) {
      qb.andWhere('alert.status = :status', { status: query.status });
    } else if (query.active) {
      qb.andWhere(`alert.status <> 'resolved'`);
    }
    if (query.severity) {
      qb.andWhere('alert.severity = :severity', { severity: query.severity });
    }
    if (query.rule) {
      qb.andWhere('alert.rule = :rule', { rule: query.rule });
    }
    if (query.subject) {
      qb.andWhere('alert.subject = :subject', { subject: query.subject });
    }
    const [items, total] = await qb.getManyAndCount();
    return PaginatedResult.of(items, total, query.page, query.limit);
  }

  async summary(): Promise<AlertSummary> {
    const rows: { severity: AlertSeverity; status: string; total: number }[] =
      await this.repository.query(
        `SELECT "severity", "status", count(*)::int AS "total" FROM "security_alerts"
          WHERE "status" <> 'resolved' GROUP BY "severity", "status"`,
      );
    const bySeverity = Object.fromEntries(ALERT_SEVERITIES.map((s) => [s, 0])) as Record<
      AlertSeverity,
      number
    >;
    let open = 0;
    let active = 0;
    for (const row of rows) {
      bySeverity[row.severity] += row.total;
      active += row.total;
      if (row.status === 'open') {
        open += row.total;
      }
    }
    return { active, open, bySeverity };
  }

  /** open -> acknowledged -> resolved. A resolved alert is closed for good. */
  async updateStatus(
    id: string,
    change: { status: 'acknowledged' | 'resolved'; note?: string },
    actor: AuthenticatedUser,
    meta: RequestMeta,
  ): Promise<SecurityAlert> {
    const alert = await this.repository.findOneBy({ id });
    if (!alert) {
      throw MonitoringErrors.alertNotFound();
    }
    if (alert.status === 'resolved' || alert.status === change.status) {
      throw MonitoringErrors.alertStatusUnchanged();
    }
    const previousStatus = alert.status;
    alert.status = change.status;
    alert.handledBy = actor.id;
    alert.handledAt = new Date();
    if (change.note !== undefined) {
      alert.note = change.note === '' ? null : change.note;
    }
    const saved = await this.repository.save(alert);
    await this.audit.record({
      action: AuditAction.SECURITY_ALERT_UPDATED,
      actorId: actor.id,
      target: { type: 'security-alert', id },
      meta,
      metadata: { rule: alert.rule, from: previousStatus, to: change.status },
    });
    return saved;
  }

  /** E-mail / name of the users referenced by the alerts (subject or handler). */
  async findUsers(
    alerts: SecurityAlert[],
  ): Promise<Map<string, { email: string; fullName: string }>> {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const ids = new Set<string>();
    for (const alert of alerts) {
      if (alert.subjectType === 'user' && uuid.test(alert.subject)) {
        ids.add(alert.subject);
      }
      if (alert.handledBy) {
        ids.add(alert.handledBy);
      }
    }
    if (ids.size === 0) {
      return new Map();
    }
    const rows: { id: string; email: string; full_name: string }[] = await this.repository.query(
      `SELECT "id", "email", "full_name" FROM "users" WHERE "id" = ANY($1::uuid[])`,
      [[...ids]],
    );
    return new Map(rows.map((row) => [row.id, { email: row.email, fullName: row.full_name }]));
  }
}
