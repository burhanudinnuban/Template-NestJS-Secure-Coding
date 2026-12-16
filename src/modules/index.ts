/**
 * Registry of feature modules.
 *
 * To add a module, run `npm run generate:module -- <name>` — it creates the module and
 * registers it here automatically. Keep the `<generator:...>` marker comments.
 */
import { AccessControlModule } from './access-control/access-control.module.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CaptchaModule } from './captcha/captcha.module.js';
import { FilesModule } from './files/files.module.js';
import { HealthModule } from './health/health.module.js';
import { IpWhitelistModule } from './ip-whitelist/ip-whitelist.module.js';
import { MenusModule } from './menus/menus.module.js';
import { MonitoringModule } from './monitoring/monitoring.module.js';
import { UsersModule } from './users/users.module.js';
// <generator:imports>

export const FEATURE_MODULES = [
  AuditModule,
  HealthModule,
  IpWhitelistModule,
  AccessControlModule,
  UsersModule,
  CaptchaModule,
  AuthModule,
  MenusModule,
  FilesModule,
  MonitoringModule,
  // <generator:modules>
];
