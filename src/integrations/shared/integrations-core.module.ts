import { Global, Module } from '@nestjs/common';
import { IntegrationsStatusController } from './status/integrations-status.controller.js';
import { WebhookVerifier } from './webhooks/webhook-verifier.service.js';

/** Building blocks shared by every integration (registered once, available everywhere). */
@Global()
@Module({
  controllers: [IntegrationsStatusController],
  providers: [WebhookVerifier],
  exports: [WebhookVerifier],
})
export class IntegrationsCoreModule {}
