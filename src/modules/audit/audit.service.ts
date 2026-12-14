import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PaginatedResult } from '../../common/dto/paginated-result.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import type { AuditAction } from './audit-action.enum.js';
import type { QueryAuditLogsDto } from './dto/query-audit-logs.dto.js';
import { AuditLog } from './entities/audit-log.entity.js';

export interface AuditEntry {
  action: AuditAction;
  actorId?: string | null;
  target?: { type: string; id: string };
  meta?: RequestMeta;
  /** Extra non-sensitive context (ids, changed field names, reasons). */
  metadata?: Record<string, unknown>;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(@InjectRepository(AuditLog) private readonly repository: Repository<AuditLog>) {}

  /**
   * Records an audit event. A failure to write the audit log is logged as an error
   * but does not break the business operation.
   */
  async record(entry: AuditEntry): Promise<void> {
    try {
      const log = this.repository.create({
        action: entry.action,
        actorId: entry.actorId ?? null,
        targetType: entry.target?.type ?? null,
        targetId: entry.target?.id ?? null,
        ip: entry.meta?.ip ?? null,
        userAgent: entry.meta?.userAgent ?? null,
        requestId: entry.meta?.requestId ?? null,
        metadata: entry.metadata ?? {},
      });
      await this.repository.save(log);
    } catch (error) {
      this.logger.error({ err: error, action: entry.action }, 'Failed to write audit log');
    }
  }

  async list(query: QueryAuditLogsDto): Promise<PaginatedResult<AuditLog>> {
    const qb = this.repository
      .createQueryBuilder('log')
      .orderBy('log.createdAt', 'DESC')
      .skip(query.skip)
      .take(query.limit);

    if (query.action) {
      qb.andWhere('log.action = :action', { action: query.action });
    }
    if (query.actorId) {
      qb.andWhere('log.actorId = :actorId', { actorId: query.actorId });
    }
    const [items, total] = await qb.getManyAndCount();
    return PaginatedResult.of(items, total, query.page, query.limit);
  }
}
