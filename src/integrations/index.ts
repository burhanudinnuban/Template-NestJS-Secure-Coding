/**
 * Registry of third-party integrations.
 *
 * Add one with `npm run generate:integration -- <name>`: it scaffolds the integration and
 * registers it here automatically. Keep the `<generator:...>` marker comments.
 */
import { NotificationModule } from './notification/notification.module.js';
import { IntegrationsCoreModule } from './shared/integrations-core.module.js';
// <generator:imports>

export const INTEGRATION_MODULES = [
  IntegrationsCoreModule,
  NotificationModule,
  // <generator:modules>
];
