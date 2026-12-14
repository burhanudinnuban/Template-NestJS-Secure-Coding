import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HttpClientFactory } from '../../infrastructure/http-client/http-client.factory.js';
import { LogNotificationChannel } from './adapters/log-notification.channel.js';
import { WebhookNotificationChannel } from './adapters/webhook-notification.channel.js';
import { UserCreatedListener } from './listeners/user-created.listener.js';
import { NotificationChannel } from './notification-channel.js';
import { type NotificationConfig, notificationConfig } from './notification.config.js';
import { NotificationProcessor } from './notification.processor.js';
import { NotificationService } from './notification.service.js';
import { NOTIFICATION_QUEUE } from './notification.types.js';

/**
 * Reference implementation of an OUTBOUND integration:
 *   config (own env schema) + port (NotificationChannel) + adapters + queue + worker + listener.
 * New integrations are scaffolded with `npm run generate:integration -- <name>`
 * (see docs/THIRD-PARTY-INTEGRATION.md).
 */
@Module({
  imports: [
    ConfigModule.forFeature(notificationConfig),
    BullModule.registerQueue({ name: NOTIFICATION_QUEUE }),
  ],
  providers: [
    {
      provide: NotificationChannel,
      inject: [notificationConfig.KEY, HttpClientFactory],
      useFactory: (config: NotificationConfig, httpClients: HttpClientFactory) =>
        config.driver === 'webhook'
          ? new WebhookNotificationChannel(httpClients, config.webhookUrl, config.webhookSecret)
          : new LogNotificationChannel(),
    },
    NotificationService,
    NotificationProcessor,
    UserCreatedListener,
  ],
  exports: [NotificationService],
})
export class NotificationModule {}
