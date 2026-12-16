import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { AppConfig } from '../../../config/configuration.js';
import { InjectRedis } from '../../../infrastructure/redis/redis.constants.js';
import { AuditAction } from '../../audit/audit-action.enum.js';
import type { AuditRecordedEvent } from '../../audit/audit.events.js';
import type { ApiRequestRecord } from '../monitoring.types.js';
import {
  DETECTION_RULES,
  type DetectionRule,
  EVENT_RULE_COOLDOWN_SECONDS,
} from './detection-rules.js';
import { SecurityAlertsService } from './security-alerts.service.js';

/** INCR with an expiry set on the first hit: a fixed window per subject. */
const COUNT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return count
`;

/** Distinct values per window. Returns {added (0/1), distinct count}. */
const DISTINCT_SCRIPT = `
local added = redis.call('SADD', KEYS[1], ARGV[1])
if redis.call('TTL', KEYS[1]) < 0 then redis.call('EXPIRE', KEYS[1], ARGV[2]) end
return {added, redis.call('SCARD', KEYS[1])}
`;

/** Audit actions that change privileges or security settings. */
const SENSITIVE_ACTIONS = new Set<string>([
  AuditAction.ROLE_CREATED,
  AuditAction.ROLE_DELETED,
  AuditAction.USER_MFA_RESET,
  AuditAction.AUTH_MFA_DISABLED,
  AuditAction.IP_WHITELIST_CREATED,
  AuditAction.IP_WHITELIST_UPDATED,
  AuditAction.IP_WHITELIST_DELETED,
]);

const nonEmptyArray = (value: unknown): boolean => Array.isArray(value) && value.length > 0;

/**
 * The security warning detector. Watches every finished request and every audit record,
 * counts suspicious patterns in Redis (shared by all instances) and raises alerts.
 *
 * It must never break or slow down a request: every failure is logged and swallowed.
 */
@Injectable()
export class SecurityDetectorService {
  private readonly logger = new Logger(SecurityDetectorService.name);
  private readonly enabled: boolean;

  constructor(
    @InjectRedis() private readonly redis: Redis,
    private readonly alerts: SecurityAlertsService,
    config: ConfigService<AppConfig, true>,
  ) {
    this.enabled = config.get('monitoring.alerts.enabled', { infer: true });
  }

  onRequest(record: ApiRequestRecord): void {
    if (!this.enabled) {
      return;
    }
    void this.inspectRequest(record).catch((error: unknown) =>
      this.logger.error({ err: error }, 'Request inspection failed'),
    );
  }

  async onAudit(event: AuditRecordedEvent): Promise<void> {
    if (!this.enabled) {
      return;
    }
    try {
      await this.inspectAudit(event);
    } catch (error) {
      this.logger.error({ err: error, action: event.entry.action }, 'Audit inspection failed');
    }
  }

  private async inspectRequest(record: ApiRequestRecord): Promise<void> {
    const { statusCode, ip, userId } = record;
    const evidence = { route: `${record.method} ${record.route}`, ip, userId };
    if (statusCode === 403 && record.errorCode === 'IP_NOT_ALLOWED') {
      if (ip) {
        await this.countAndRaise(DETECTION_RULES.blockedIp, ip, evidence);
      }
    } else if (statusCode === 403) {
      const rule = userId
        ? DETECTION_RULES.accessDenied
        : { ...DETECTION_RULES.accessDenied, subjectType: 'ip' as const };
      const subject = userId ?? ip;
      if (subject) {
        await this.countAndRaise(rule, subject, evidence);
      }
    } else if (statusCode === 404 && ip) {
      await this.countAndRaise(DETECTION_RULES.notFound, ip, evidence);
    } else if (statusCode === 429 && ip) {
      await this.countAndRaise(DETECTION_RULES.rateLimited, ip, evidence);
    } else if (statusCode >= 500) {
      await this.countAndRaise(DETECTION_RULES.errorSpike, 'global', {
        ...evidence,
        errorCode: record.errorCode,
      });
    }
  }

  private async inspectAudit({ entry }: AuditRecordedEvent): Promise<void> {
    const ip = entry.meta?.ip ?? null;
    const userId = entry.actorId ?? null;
    const metadata = entry.metadata ?? {};
    const evidence = { action: entry.action, ip, userId, requestId: entry.meta?.requestId ?? null };

    switch (entry.action) {
      case AuditAction.AUTH_LOGIN_FAILED: {
        if (!ip) {
          return;
        }
        await this.countAndRaise(DETECTION_RULES.bruteForce, ip, evidence);
        const emailHash = typeof metadata.emailHash === 'string' ? metadata.emailHash : null;
        if (emailHash) {
          await this.distinctAndRaise(DETECTION_RULES.passwordSpraying, ip, emailHash, evidence);
        }
        return;
      }
      case AuditAction.AUTH_LOGIN_LOCKED: {
        const account =
          typeof metadata.emailHash === 'string' ? metadata.emailHash : (userId ?? ip);
        if (account) {
          await this.raiseOnce(DETECTION_RULES.accountLocked, account, evidence);
        }
        return;
      }
      case AuditAction.AUTH_MFA_FAILED:
        if (userId) {
          await this.countAndRaise(DETECTION_RULES.mfaBruteForce, userId, evidence);
        }
        return;
      case AuditAction.AUTH_REFRESH_TOKEN_REUSED:
        if (userId) {
          await this.raiseOnce(DETECTION_RULES.tokenReuse, userId, evidence);
        }
        return;
      case AuditAction.AUTH_MFA_RECOVERY_CODE_USED:
        if (userId) {
          await this.raiseOnce(DETECTION_RULES.recoveryCodeUsed, userId, evidence);
        }
        return;
      case AuditAction.FILE_MALWARE_DETECTED:
        if (userId) {
          await this.raiseOnce(DETECTION_RULES.malwareUpload, userId, {
            ...evidence,
            signature: typeof metadata.signature === 'string' ? metadata.signature : null,
          });
        }
        return;
      default:
        break;
    }

    const privilegeChange =
      SENSITIVE_ACTIONS.has(entry.action) ||
      (entry.action === AuditAction.ROLE_UPDATED && nonEmptyArray(metadata.addedPermissions)) ||
      (entry.action === AuditAction.USER_UPDATED && nonEmptyArray(metadata.addedRoles));
    if (privilegeChange && userId) {
      await this.raiseOnce(DETECTION_RULES.sensitiveChange, userId, {
        ...evidence,
        target: entry.target ?? null,
      });
    }
  }

  /** Threshold rule: raises when the count in the window reaches the threshold (once). */
  private async countAndRaise(
    rule: DetectionRule,
    subject: string,
    evidence: Record<string, unknown>,
  ): Promise<void> {
    const window = rule.windowSeconds ?? 300;
    const count = Number(await this.redis.eval(COUNT_SCRIPT, 1, this.key(rule, subject), window));
    if (count === rule.threshold) {
      await this.alerts.raise(rule, subject, { ...evidence, count, windowSeconds: window });
    }
  }

  /** Like countAndRaise, counting DISTINCT values (e.g. accounts tried from one address). */
  private async distinctAndRaise(
    rule: DetectionRule,
    subject: string,
    value: string,
    evidence: Record<string, unknown>,
  ): Promise<void> {
    const window = rule.windowSeconds ?? 300;
    const [added, distinct] = (await this.redis.eval(
      DISTINCT_SCRIPT,
      1,
      this.key(rule, subject),
      value,
      window,
    )) as [number, number];
    if (added === 1 && distinct === rule.threshold) {
      await this.alerts.raise(rule, subject, {
        ...evidence,
        distinctAccounts: distinct,
        windowSeconds: window,
      });
    }
  }

  /** Event rule, with a cooldown so a flood of events does not mean a flood of writes. */
  private async raiseOnce(
    rule: DetectionRule,
    subject: string,
    evidence: Record<string, unknown>,
  ): Promise<void> {
    const first = await this.redis.set(
      this.key(rule, subject),
      '1',
      'EX',
      EVENT_RULE_COOLDOWN_SECONDS,
      'NX',
    );
    if (first === 'OK') {
      await this.alerts.raise(rule, subject, evidence);
    }
  }

  private key(rule: DetectionRule, subject: string): string {
    return `monitoring:detect:${rule.id}:${subject}`;
  }
}
