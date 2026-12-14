import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../../common/decorators/index.js';
import { Role } from '../../../common/enums/role.enum.js';
import { HttpClientFactory } from '../../../infrastructure/http-client/http-client.factory.js';
import { IntegrationStatusDto } from './integration-status.dto.js';

/**
 * Operational view of every third-party connection: circuit breaker state, last success,
 * last failure. Admin only (it reveals which systems the application talks to).
 */
@ApiTags('Integrations')
@ApiCookieAuth()
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller({ path: 'integrations', version: '1' })
export class IntegrationsStatusController {
  constructor(private readonly httpClients: HttpClientFactory) {}

  @Get('status')
  @ApiOkResponse({ type: IntegrationStatusDto, isArray: true })
  status(): IntegrationStatusDto[] {
    return this.httpClients.listStatus();
  }
}
