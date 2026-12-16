import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, ReqMeta } from '../../../common/decorators/index.js';
import type { PaginatedResult } from '../../../common/dto/paginated-result.js';
import type { AuthenticatedUser } from '../../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../../common/interfaces/request-meta.interface.js';
import {
  ApiDataResponse,
  ApiPaginatedResponse,
} from '../../../common/swagger/api-response.decorators.js';
import { RequirePermissions } from '../../access-control/decorators/access-policy.decorator.js';
import {
  QuerySecurityAlertsDto,
  SecurityAlertResponseDto,
  SecurityAlertSummaryDto,
  UpdateSecurityAlertDto,
} from '../dto/security-alert.dto.js';
import { SecurityAlertPermissions } from '../monitoring.permissions.js';
import { SecurityAlertsService } from './security-alerts.service.js';

@ApiTags('Monitoring')
@ApiCookieAuth()
@ApiBearerAuth()
@Controller({ path: 'security-alerts', version: '1' })
export class SecurityAlertsController {
  constructor(private readonly alerts: SecurityAlertsService) {}

  @Get()
  @RequirePermissions(SecurityAlertPermissions.READ)
  @ApiPaginatedResponse(SecurityAlertResponseDto)
  async list(
    @Query() query: QuerySecurityAlertsDto,
  ): Promise<PaginatedResult<SecurityAlertResponseDto>> {
    const result = await this.alerts.list(query);
    const users = await this.alerts.findUsers(result.items);
    return result.map((alert) => SecurityAlertResponseDto.fromEntity(alert, users));
  }

  /** Counts for the navigation badge / dashboard. */
  @Get('summary')
  @RequirePermissions(SecurityAlertPermissions.READ)
  @ApiDataResponse(SecurityAlertSummaryDto)
  summary(): Promise<SecurityAlertSummaryDto> {
    return this.alerts.summary();
  }

  /** Acknowledge (someone is on it) or resolve (handled / harmless). */
  @Patch(':id')
  @RequirePermissions(SecurityAlertPermissions.MANAGE)
  @ApiDataResponse(SecurityAlertResponseDto)
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSecurityAlertDto,
    @CurrentUser() actor: AuthenticatedUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<SecurityAlertResponseDto> {
    const alert = await this.alerts.updateStatus(id, dto, actor, meta);
    return SecurityAlertResponseDto.fromEntity(alert, await this.alerts.findUsers([alert]));
  }
}
