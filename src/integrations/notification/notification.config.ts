import type { ConfigType } from '@nestjs/config';
import { z } from 'zod';
import { envFields } from '#config/env.schema.js';
import {
  defineIntegrationConfig,
  withEnvDefaults,
} from '#integrations/shared/integration-config.js';

/**
 * Environment variables of the notification integration (validated at startup).
 *
 * Each driver declares exactly the variables it needs, so a misconfiguration (e.g. driver
 * "webhook" without a secret) is rejected at boot instead of failing at the first send.
 */
const schema = z
  .preprocess(
    withEnvDefaults({ NOTIFICATION_DRIVER: 'log' }),
    z.discriminatedUnion('NOTIFICATION_DRIVER', [
      z.object({ NOTIFICATION_DRIVER: z.literal('log') }),
      z.object({
        NOTIFICATION_DRIVER: z.literal('webhook'),
        NOTIFICATION_WEBHOOK_URL: envFields.httpUrl,
        NOTIFICATION_WEBHOOK_SECRET: envFields.secret,
      }),
    ]),
  )
  .transform((env) =>
    env.NOTIFICATION_DRIVER === 'webhook'
      ? {
          driver: 'webhook' as const,
          webhookUrl: env.NOTIFICATION_WEBHOOK_URL,
          webhookSecret: env.NOTIFICATION_WEBHOOK_SECRET,
        }
      : { driver: 'log' as const },
  );

export const notificationConfig = defineIntegrationConfig('notification', schema);
export type NotificationConfig = ConfigType<typeof notificationConfig>;
