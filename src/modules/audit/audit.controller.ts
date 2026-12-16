import { Controller, Get, Header, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOkResponse, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser, ReqMeta } from '../../common/decorators/index.js';
import { SkipResponseTransform } from '../../common/decorators/skip-response-transform.decorator.js';
import type { PaginatedResult } from '../../common/dto/paginated-result.js';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import { toCsv } from '../../common/security/csv.util.js';
import {
  ApiDataResponse,
  ApiPaginatedResponse,
} from '../../common/swagger/api-response.decorators.js';
import { RequirePermissions } from '../access-control/decorators/access-policy.decorator.js';
import { AuditAction } from './audit-action.enum.js';
import { AuditPermissions } from './audit.permissions.js';
import { AuditService } from './audit.service.js';
import { AuditIntegrityReportDto, AuditLogResponseDto } from './dto/audit-log-response.dto.js';
import { AuditLogFilterDto, QueryAuditLogsDto } from './dto/query-audit-logs.dto.js';

const ONE_MINUTE_MS = 60_000;

const EXPORT_COLUMNS = [
  'createdAt',
  'action',
  'actorEmail',
  'actorId',
  'targetType',
  'targetId',
  'ip',
  'userAgent',
  'requestId',
  'metadata',
  'sealed',
] as const;

@ApiTags('Audit Logs')
@ApiCookieAuth()
@ApiBearerAuth()
@Controller({ path: 'audit-logs', version: '1' })
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @RequirePermissions(AuditPermissions.READ)
  @ApiPaginatedResponse(AuditLogResponseDto)
  async list(@Query() query: QueryAuditLogsDto): Promise<PaginatedResult<AuditLogResponseDto>> {
    const result = await this.auditService.list(query);
    const actors = await this.auditService.findActors(result.items);
    return result.map((log) => AuditLogResponseDto.fromEntity(log, actors));
  }

  /** CSV for auditors (newest first, at most 10 000 rows). The export itself is audited. */
  @Get('export')
  @RequirePermissions(AuditPermissions.READ)
  @Throttle({ default: { limit: 5, ttl: ONE_MINUTE_MS } })
  @SkipResponseTransform()
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @ApiProduces('text/csv')
  @ApiOkResponse({ description: 'CSV file', schema: { type: 'string' } })
  async export(
    @Query() filter: AuditLogFilterDto,
    @CurrentUser() actor: AuthenticatedUser,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) response: { setHeader(name: string, value: string): void },
  ): Promise<string> {
    const logs = await this.auditService.exportRows(filter);
    const actors = await this.auditService.findActors(logs);
    await this.auditService.record({
      action: AuditAction.AUDIT_EXPORTED,
      actorId: actor.id,
      meta,
      metadata: { rows: logs.length, filter: Object.fromEntries(Object.entries(filter)) },
    });
    const day = new Date().toISOString().slice(0, 10);
    response.setHeader('Content-Disposition', `attachment; filename="audit-logs-${day}.csv"`);
    return toCsv([
      EXPORT_COLUMNS,
      ...logs.map((log) => [
        log.createdAt,
        log.action,
        (log.actorId && actors.get(log.actorId)?.email) ?? '',
        log.actorId,
        log.targetType,
        log.targetId,
        log.ip,
        log.userAgent,
        log.requestId,
        log.metadata,
        log.hash !== null,
      ]),
    ]);
  }

  /** Recomputes the whole integrity chain (expensive: rate limited). */
  @Get('integrity')
  @RequirePermissions(AuditPermissions.READ)
  @Throttle({ default: { limit: 3, ttl: ONE_MINUTE_MS } })
  @ApiDataResponse(AuditIntegrityReportDto)
  async verifyIntegrity(): Promise<AuditIntegrityReportDto> {
    return AuditIntegrityReportDto.from(await this.auditService.verifyIntegrity());
  }
}
