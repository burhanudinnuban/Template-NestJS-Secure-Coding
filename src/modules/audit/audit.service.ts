import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type SelectQueryBuilder } from 'typeorm';
import { PaginatedResult } from '../../common/dto/paginated-result.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import type { AppConfig } from '../../config/configuration.js';
import type { AuditAction } from './audit-action.enum.js';
import { AuditEvents, AuditRecordedEvent } from './audit.events.js';
import {
  deriveAuditKey,
  sealAuditRecord,
  sealsEqual,
  toJsonData,
  type SealableAuditRecord,
} from './audit-integrity.js';
import type { AuditLogFilterDto } from './dto/query-audit-logs.dto.js';
import { AuditLog } from './entities/audit-log.entity.js';

export interface AuditEntry {
  action: AuditAction;
  actorId?: string | null;
  target?: { type: string; id: string };
  meta?: RequestMeta;
  /** Extra non-sensitive context (ids, changed field names, reasons). */
  metadata?: Record<string, unknown>;
}

/** Who performed an action (users are soft-deleted, so the name survives a deletion). */
export interface AuditActor {
  id: string;
  email: string;
  fullName: string;
  deleted: boolean;
}

export interface AuditIntegrityReport {
  /** No sealed record was changed, removed or re-ordered. */
  valid: boolean;
  sealedRecords: number;
  /** Records without a seal: written before sealing existed or by an older release. */
  unsealedRecords: number;
  /** The first record where the chain breaks. */
  firstBrokenRecord: { id: string; seq: string; reason: 'chain-link' | 'content' } | null;
  /** Seal of the newest record: keep a copy elsewhere to also detect a removed tail. */
  headHash: string | null;
  verifiedAt: Date;
}

/** Serialises the chain: each record needs the seal of the one before it. */
const CHAIN_LOCK_KEY = 0x6175_6469; // "audi"
const VERIFY_BATCH_SIZE = 1000;
export const AUDIT_EXPORT_MAX_ROWS = 10_000;

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);
  private readonly key: Buffer;

  constructor(
    @InjectRepository(AuditLog) private readonly repository: Repository<AuditLog>,
    private readonly events: EventEmitter2,
    config: ConfigService<AppConfig, true>,
  ) {
    this.key = deriveAuditKey(config.get('monitoring.auditKeyMaterial', { infer: true }));
  }

  /**
   * Records an audit event, sealed in the integrity chain. A failure to write the audit log is
   * logged as an error but does not break the business operation.
   */
  async record(entry: AuditEntry): Promise<void> {
    try {
      const record: SealableAuditRecord = {
        id: randomUUID(),
        action: entry.action,
        actorId: entry.actorId ?? null,
        targetType: entry.target?.type ?? null,
        targetId: entry.target?.id ?? null,
        ip: entry.meta?.ip ?? null,
        userAgent: entry.meta?.userAgent?.slice(0, 255) ?? null,
        requestId: entry.meta?.requestId ?? null,
        metadata: toJsonData(entry.metadata),
        createdAt: new Date(),
      };
      await this.repository.manager.transaction(async (manager) => {
        await manager.query('SELECT pg_advisory_xact_lock($1)', [CHAIN_LOCK_KEY]);
        const previous = await manager
          .createQueryBuilder(AuditLog, 'log')
          .select('log.hash', 'hash')
          .where('log.hash IS NOT NULL')
          .orderBy('log.seq', 'DESC')
          .limit(1)
          .getRawOne<{ hash: string }>();
        const prevHash = previous?.hash ?? null;
        await manager.query(
          `INSERT INTO "audit_logs" ("id", "action", "actor_id", "target_type", "target_id", "ip",
             "user_agent", "request_id", "metadata", "created_at", "prev_hash", "hash")
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
          [
            record.id,
            record.action,
            record.actorId,
            record.targetType,
            record.targetId,
            record.ip,
            record.userAgent,
            record.requestId,
            JSON.stringify(record.metadata),
            record.createdAt,
            prevHash,
            sealAuditRecord(this.key, prevHash, record),
          ],
        );
      });
      // Not awaited: the warning detector must never slow down or break the request.
      void this.events
        .emitAsync(AuditEvents.RECORDED, new AuditRecordedEvent(entry, record.createdAt))
        .catch((error: unknown) =>
          this.logger.error({ err: error, action: entry.action }, 'Audit listener failed'),
        );
    } catch (error) {
      this.logger.error({ err: error, action: entry.action }, 'Failed to write audit log');
    }
  }

  async list(
    query: AuditLogFilterDto & { skip: number; page: number; limit: number },
  ): Promise<PaginatedResult<AuditLog>> {
    const qb = this.filtered(query).skip(query.skip).take(query.limit);
    const [items, total] = await qb.getManyAndCount();
    return PaginatedResult.of(items, total, query.page, query.limit);
  }

  /** Newest first, at most AUDIT_EXPORT_MAX_ROWS (narrow the filter for older records). */
  exportRows(filter: AuditLogFilterDto): Promise<AuditLog[]> {
    return this.filtered(filter).take(AUDIT_EXPORT_MAX_ROWS).getMany();
  }

  /** Names of the actors of the given records (one query, deleted users included). */
  async findActors(logs: AuditLog[]): Promise<Map<string, AuditActor>> {
    const ids = [...new Set(logs.map((log) => log.actorId).filter((id) => id !== null))];
    if (ids.length === 0) {
      return new Map();
    }
    const rows: { id: string; email: string; full_name: string; deleted: boolean }[] =
      await this.repository.manager.query(
        `SELECT "id", "email", "full_name", "deleted_at" IS NOT NULL AS "deleted"
           FROM "users" WHERE "id" = ANY($1::uuid[])`,
        [ids],
      );
    return new Map(
      rows.map((row) => [
        row.id,
        { id: row.id, email: row.email, fullName: row.full_name, deleted: row.deleted },
      ]),
    );
  }

  /**
   * Walks the whole chain in order and recomputes every seal. Reads in batches (keyset
   * pagination), so memory stays flat however long the trail is.
   */
  async verifyIntegrity(): Promise<AuditIntegrityReport> {
    let lastSeq = '0';
    let previousHash: string | null = null;
    let sealedRecords = 0;
    let unsealedRecords = 0;

    for (;;) {
      const batch = await this.repository
        .createQueryBuilder('log')
        .where('log.seq > :lastSeq', { lastSeq })
        .orderBy('log.seq', 'ASC')
        .take(VERIFY_BATCH_SIZE)
        .getMany();
      for (const log of batch) {
        lastSeq = log.seq;
        if (log.hash === null) {
          unsealedRecords += 1;
          continue;
        }
        const broken = (reason: 'chain-link' | 'content'): AuditIntegrityReport => ({
          valid: false,
          sealedRecords,
          unsealedRecords,
          firstBrokenRecord: { id: log.id, seq: log.seq, reason },
          headHash: null,
          verifiedAt: new Date(),
        });
        if (log.prevHash !== previousHash) {
          return broken('chain-link');
        }
        if (!sealsEqual(log.hash, sealAuditRecord(this.key, log.prevHash, log))) {
          return broken('content');
        }
        previousHash = log.hash;
        sealedRecords += 1;
      }
      if (batch.length < VERIFY_BATCH_SIZE) {
        break;
      }
    }
    return {
      valid: true,
      sealedRecords,
      unsealedRecords,
      firstBrokenRecord: null,
      headHash: previousHash,
      verifiedAt: new Date(),
    };
  }

  private filtered(filter: AuditLogFilterDto): SelectQueryBuilder<AuditLog> {
    const qb = this.repository
      .createQueryBuilder('log')
      .orderBy('log.createdAt', 'DESC')
      .addOrderBy('log.seq', 'DESC');
    if (filter.action) {
      qb.andWhere('log.action = :action', { action: filter.action });
    }
    if (filter.actorId) {
      qb.andWhere('log.actorId = :actorId', { actorId: filter.actorId });
    }
    if (filter.targetType) {
      qb.andWhere('log.targetType = :targetType', { targetType: filter.targetType });
    }
    if (filter.targetId) {
      qb.andWhere('log.targetId = :targetId', { targetId: filter.targetId });
    }
    if (filter.ip) {
      qb.andWhere('log.ip = :ip', { ip: filter.ip });
    }
    if (filter.from) {
      qb.andWhere('log.createdAt >= :from', { from: filter.from });
    }
    if (filter.to) {
      qb.andWhere('log.createdAt < :to', { to: filter.to });
    }
    return qb;
  }
}
