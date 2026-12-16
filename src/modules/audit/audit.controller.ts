import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { PaginatedResult } from '../../common/dto/paginated-result.js';
import { ApiPaginatedResponse } from '../../common/swagger/api-response.decorators.js';
import { RequirePermissions } from '../access-control/decorators/access-policy.decorator.js';
import { AuditPermissions } from './audit.permissions.js';
import { AuditService } from './audit.service.js';
import { AuditLogResponseDto } from './dto/audit-log-response.dto.js';
import { QueryAuditLogsDto } from './dto/query-audit-logs.dto.js';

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
    return result.map((log) => AuditLogResponseDto.fromEntity(log));
  }
}
