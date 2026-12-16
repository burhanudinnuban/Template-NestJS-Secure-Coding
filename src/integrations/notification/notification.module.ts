import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../config/configuration.js';
import { HttpClientFactory } from '../../infrastructure/http-client/http-client.factory.js';
import { LogNotificationChannel } from './adapters/log-notification.channel.js';
import { WebhookNotificationChannel } from './adapters/webhook-notification.channel.js';
import { PasswordResetRequestedListener } from './listeners/password-reset-requested.listener.js';
import { SecurityAlertRaisedListener } from './listeners/security-alert-raised.listener.js';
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
      inject: [notificationConfig.KEY, HttpClientFactory, ConfigService],
      useFactory: (
        config: NotificationConfig,
        httpClients: HttpClientFactory,
        appConfig: ConfigService<AppConfig, true>,
      ) =>
        config.driver === 'webhook'
          ? new WebhookNotificationChannel(httpClients, config.webhookUrl, config.webhookSecret)
          : new LogNotificationChannel(appConfig.get('app.isDevelopment', { infer: true })),
    },
    NotificationService,
    NotificationProcessor,
    UserCreatedListener,
    PasswordResetRequestedListener,
    SecurityAlertRaisedListener,
  ],
  exports: [NotificationService],
})
export class NotificationModule {}
