import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ApiDataResponse } from '../../../common/swagger/api-response.decorators.js';
import { RequirePermissions } from '../../access-control/decorators/access-policy.decorator.js';
import { ApiTrafficReportDto, QueryApiTrafficDto } from '../dto/api-traffic.dto.js';
import { MonitoringErrors } from '../monitoring.errors.js';
import { AnalyticsPermissions } from '../monitoring.permissions.js';
import { ApiAnalyticsService } from './api-analytics.service.js';

const DAY_MS = 24 * 3600 * 1000;
const MAX_RANGE_MS = 31 * DAY_MS;

@ApiTags('Monitoring')
@ApiCookieAuth()
@ApiBearerAuth()
@Controller({ path: 'analytics', version: '1' })
export class ApiAnalyticsController {
  constructor(private readonly analytics: ApiAnalyticsService) {}

  /** API traffic of a period (default: the last 24 hours, at most 31 days). */
  @Get('api-traffic')
  @RequirePermissions(AnalyticsPermissions.READ)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiDataResponse(ApiTrafficReportDto)
  async apiTraffic(@Query() query: QueryApiTrafficDto): Promise<ApiTrafficReportDto> {
    const to = query.to ? new Date(query.to) : new Date();
    const from = query.from ? new Date(query.from) : new Date(to.getTime() - DAY_MS);
    if (from >= to || to.getTime() - from.getTime() > MAX_RANGE_MS) {
      throw MonitoringErrors.invalidRange();
    }
    return ApiTrafficReportDto.from(
      await this.analytics.report({ from, to, timezone: query.timezone ?? 'UTC' }),
    );
  }
}
