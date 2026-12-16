import { Column, Entity, Index } from 'typeorm';
import { AppBaseEntity } from '../../../common/entities/base.entity.js';

export const ALERT_SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number];

export const ALERT_STATUSES = ['open', 'acknowledged', 'resolved'] as const;
export type AlertStatus = (typeof ALERT_STATUSES)[number];

/** What the alert is about: an IP address, a user, an account (e-mail hash) or the system. */
export const ALERT_SUBJECT_TYPES = ['ip', 'user', 'account', 'system'] as const;
export type AlertSubjectType = (typeof ALERT_SUBJECT_TYPES)[number];

/**
 * A suspicious pattern found by the warning detector. While an alert is not resolved, new
 * detections of the same rule for the same subject only increase `occurrences` (no flood).
 */
@Entity({ name: 'security_alerts' })
@Index('UQ_security_alerts_active', ['rule', 'subject'], {
  unique: true,
  where: `"status" <> 'resolved'`,
})
@Index('IDX_security_alerts_status_last_seen', ['status', 'lastSeenAt'])
export class SecurityAlert extends AppBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  rule: string;

  @Column({ type: 'varchar', length: 16 })
  severity: AlertSeverity;

  @Column({ type: 'varchar', length: 16, default: 'open' })
  status: AlertStatus;

  @Column({ name: 'subject_type', type: 'varchar', length: 16 })
  subjectType: AlertSubjectType;

  /** IP address, user id, e-mail hash or `global`. */
  @Column({ type: 'varchar', length: 128 })
  subject: string;

  /** Evidence of the latest detection (counts, window, ip, user...). Never secrets. */
  @Column({ type: 'jsonb', default: {} })
  details: Record<string, unknown>;

  @Column({ type: 'integer', default: 1 })
  occurrences: number;

  @Column({ name: 'first_seen_at', type: 'timestamptz' })
  firstSeenAt: Date;

  @Column({ name: 'last_seen_at', type: 'timestamptz' })
  lastSeenAt: Date;

  @Column({ name: 'handled_by', type: 'uuid', nullable: true })
  handledBy: string | null;

  @Column({ name: 'handled_at', type: 'timestamptz', nullable: true })
  handledAt: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;
}
