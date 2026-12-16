import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard } from '@nestjs/throttler';
import { CoreModule } from './core/core.module.js';
import { InfrastructureModule } from './infrastructure/infrastructure.module.js';
import { INTEGRATION_MODULES } from './integrations/index.js';
import { PermissionsGuard } from './modules/access-control/guards/permissions.guard.js';
import { JwtAuthGuard } from './modules/auth/guards/jwt-auth.guard.js';
import { FEATURE_MODULES } from './modules/index.js';
import { IpWhitelistGuard } from './modules/ip-whitelist/guards/ip-whitelist.guard.js';

@Module({
  imports: [CoreModule, InfrastructureModule, ...FEATURE_MODULES, ...INTEGRATION_MODULES],
  providers: [
    // Global guards. ORDER MATTERS: IP allow-list -> rate limit -> authenticate -> authorize.
    // The IP check is first: unknown networks are rejected before any other work (no Redis,
    // no token parsing). Authorization is deny-by-default: see access-policy.decorator.ts.
    { provide: APP_GUARD, useExisting: IpWhitelistGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useExisting: JwtAuthGuard },
    { provide: APP_GUARD, useExisting: PermissionsGuard },
  ],
})
export class AppModule {}
