import { Injectable } from '@nestjs/common';
import { isDatabaseError, PgErrorCode } from '../../common/database/query.utils.js';
import { PaginatedResult } from '../../common/dto/paginated-result.js';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import { normalizeIpNetwork, parseIpNetwork } from '../../common/security/ip-address.util.js';
import { AuditAction } from '../audit/audit-action.enum.js';
import { AuditService } from '../audit/audit.service.js';
import type { CreateIpWhitelistEntryDto } from './dto/create-ip-whitelist-entry.dto.js';
import type { QueryIpWhitelistDto } from './dto/query-ip-whitelist.dto.js';
import type { UpdateIpWhitelistEntryDto } from './dto/update-ip-whitelist-entry.dto.js';
import type { IpWhitelistEntry } from './entities/ip-whitelist-entry.entity.js';
import { IpAccessService, type IpRuleInput } from './ip-access.service.js';
import { IpWhitelistErrors } from './ip-whitelist.errors.js';
import { IpWhitelistRepository } from './ip-whitelist.repository.js';

/** Upper bound of database entries: keeps the in-memory check fast and the list reviewable. */
export const MAX_IP_WHITELIST_ENTRIES = 1_000;

/**
 * Administration of the database part of the IP allow-list.
 * Every change is audited and takes effect immediately on all instances (IpAccessService).
 */
@Injectable()
export class IpWhitelistService {
  constructor(
    private readonly entries: IpWhitelistRepository,
    private readonly ipAccess: IpAccessService,
    private readonly audit: AuditService,
  ) {}

  async list(query: QueryIpWhitelistDto): Promise<PaginatedResult<IpWhitelistEntry>> {
    const [items, total] = await this.entries.findPaginated(query);
    return PaginatedResult.of(items, total, query.page, query.limit);
  }

  async getById(id: string): Promise<IpWhitelistEntry> {
    const entry = await this.entries.findById(id);
    if (!entry) {
      throw IpWhitelistErrors.notFound();
    }
    return entry;
  }

  async create(
    dto: CreateIpWhitelistEntryDto,
    actor: AuthenticatedUser,
    meta: RequestMeta,
  ): Promise<IpWhitelistEntry> {
    const cidr = this.canonical(dto.cidr);
    const expiresAt = this.parseExpiry(dto.expiresAt);
    if (await this.entries.existsByCidr(cidr)) {
      throw IpWhitelistErrors.duplicate();
    }
    if ((await this.entries.count()) >= MAX_IP_WHITELIST_ENTRIES) {
      throw IpWhitelistErrors.limitReached(MAX_IP_WHITELIST_ENTRIES);
    }

    let entry: IpWhitelistEntry;
    try {
      entry = await this.entries.save(
        this.entries.create({
          cidr,
          label: dto.label,
          description: dto.description ?? null,
          isActive: dto.isActive ?? true,
          expiresAt: expiresAt ?? null,
        }),
      );
    } catch (error) {
      if (isDatabaseError(error, PgErrorCode.UNIQUE_VIOLATION)) {
        throw IpWhitelistErrors.duplicate();
      }
      throw error;
    }

    await this.audit.record({
      action: AuditAction.IP_WHITELIST_CREATED,
      actorId: actor.id,
      target: { type: 'ip-whitelist', id: entry.id },
      meta,
      metadata: { cidr: entry.cidr, isActive: entry.isActive, expiresAt: entry.expiresAt },
    });
    await this.ipAccess.invalidate();
    return entry;
  }

  async update(
    id: string,
    dto: UpdateIpWhitelistEntryDto,
    actor: AuthenticatedUser,
    meta: RequestMeta,
  ): Promise<IpWhitelistEntry> {
    const entry = await this.getById(id);
    const before = { cidr: entry.cidr, isActive: entry.isActive, expiresAt: entry.expiresAt };

    // Explicit assignment (no Object.assign) = no mass assignment.
    if (dto.cidr !== undefined) {
      const cidr = this.canonical(dto.cidr);
      if (cidr !== normalizeIpNetwork(entry.cidr) && (await this.entries.existsByCidr(cidr))) {
        throw IpWhitelistErrors.duplicate();
      }
      entry.cidr = cidr;
    }
    if (dto.expiresAt !== undefined) {
      entry.expiresAt = this.parseExpiry(dto.expiresAt);
    }
    if (dto.label !== undefined) {
      entry.label = dto.label;
    }
    if (dto.description !== undefined) {
      entry.description = dto.description;
    }
    if (dto.isActive !== undefined) {
      entry.isActive = dto.isActive;
    }

    await this.assertNoSelfLockout(meta.ip, entry.id, entry);

    let saved: IpWhitelistEntry;
    try {
      saved = await this.entries.save(entry);
    } catch (error) {
      if (isDatabaseError(error, PgErrorCode.UNIQUE_VIOLATION)) {
        throw IpWhitelistErrors.duplicate();
      }
      throw error;
    }

    await this.audit.record({
      action: AuditAction.IP_WHITELIST_UPDATED,
      actorId: actor.id,
      target: { type: 'ip-whitelist', id: entry.id },
      meta,
      metadata: {
        before,
        after: { cidr: saved.cidr, isActive: saved.isActive, expiresAt: saved.expiresAt },
        changedFields: Object.keys(dto),
      },
    });
    await this.ipAccess.invalidate();
    return saved;
  }

  async remove(id: string, actor: AuthenticatedUser, meta: RequestMeta): Promise<void> {
    const entry = await this.getById(id);
    await this.assertNoSelfLockout(meta.ip, entry.id, null);
    await this.entries.delete(entry.id);

    await this.audit.record({
      action: AuditAction.IP_WHITELIST_DELETED,
      actorId: actor.id,
      target: { type: 'ip-whitelist', id: entry.id },
      meta,
      metadata: { cidr: entry.cidr, label: entry.label },
    });
    await this.ipAccess.invalidate();
  }

  // ---------- Rules ----------

  /** Canonical form (`::ffff:10.0.0.1` -> `10.0.0.1/32`); rejects networks inside the master list. */
  private canonical(input: string): string {
    const network = parseIpNetwork(input);
    const cidr = normalizeIpNetwork(input);
    // The DTO already validated the value; this guards direct service calls.
    if (!network || !cidr) {
      throw IpWhitelistErrors.invalidNetwork();
    }
    if (this.ipAccess.isCoveredByMaster(network)) {
      throw IpWhitelistErrors.coveredByMaster();
    }
    return cidr;
  }

  private parseExpiry(value: string | null | undefined): Date | null {
    if (value === undefined || value === null) {
      return null;
    }
    const expiresAt = new Date(value);
    if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
      throw IpWhitelistErrors.expiryInPast();
    }
    return expiresAt;
  }

  /**
   * Refuses a change after which the administrator's OWN current IP would no longer be
   * allowed (they would lose access to the API in the middle of their session).
   * `changed` = the entry after the change, or null when it is deleted.
   */
  private async assertNoSelfLockout(
    actorIp: string | null,
    entryId: string,
    changed: IpWhitelistEntry | null,
  ): Promise<void> {
    if (!this.ipAccess.enabled) {
      return;
    }
    const others: IpRuleInput[] = (await this.entries.findEffective()).filter(
      (entry) => entry.id !== entryId,
    );
    if (changed?.isActive) {
      others.push({ cidr: changed.cidr, expiresAt: changed.expiresAt });
    }
    if (!this.ipAccess.isAllowedWith(actorIp, others)) {
      throw IpWhitelistErrors.selfLockout();
    }
  }
}
