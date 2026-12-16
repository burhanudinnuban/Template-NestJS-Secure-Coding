import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { HttpClientFactory } from '../../../infrastructure/http-client/http-client.factory.js';
import { RequirePermissions } from '../../../modules/access-control/decorators/access-policy.decorator.js';
import { IntegrationPermissions } from '../integrations.permissions.js';
import { IntegrationStatusDto } from './integration-status.dto.js';

/**
 * Operational view of every third-party connection: circuit breaker state, last success,
 * last failure. Restricted (it reveals which systems the application talks to).
 */
@ApiTags('Integrations')
@ApiCookieAuth()
@ApiBearerAuth()
@Controller({ path: 'integrations', version: '1' })
export class IntegrationsStatusController {
  constructor(private readonly httpClients: HttpClientFactory) {}

  @Get('status')
  @RequirePermissions(IntegrationPermissions.READ)
  @ApiOkResponse({ type: IntegrationStatusDto, isArray: true })
  status(): IntegrationStatusDto[] {
    return this.httpClients.listStatus();
  }
}
