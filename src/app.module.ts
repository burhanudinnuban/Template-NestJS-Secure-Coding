import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard } from '@nestjs/throttler';
import { RolesGuard } from './common/guards/roles.guard.js';
import { CoreModule } from './core/core.module.js';
import { InfrastructureModule } from './infrastructure/infrastructure.module.js';
import { INTEGRATION_MODULES } from './integrations/index.js';
import { JwtAuthGuard } from './modules/auth/guards/jwt-auth.guard.js';
import { FEATURE_MODULES } from './modules/index.js';

@Module({
  imports: [CoreModule, InfrastructureModule, ...FEATURE_MODULES, ...INTEGRATION_MODULES],
  providers: [
    // Global guards. ORDER MATTERS: rate limit -> authenticate -> authorize.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useExisting: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
