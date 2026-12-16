import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IpWhitelistEntry } from './entities/ip-whitelist-entry.entity.js';
import { IpWhitelistGuard } from './guards/ip-whitelist.guard.js';
import { IpAccessService } from './ip-access.service.js';
import { IpWhitelistController } from './ip-whitelist.controller.js';
import { IpWhitelistRepository } from './ip-whitelist.repository.js';
import { IpWhitelistService } from './ip-whitelist.service.js';

/**
 * Application-layer IP allow-list: master list from the environment + entries managed by
 * administrators. The guard is registered globally (first) in AppModule.
 */
@Module({
  imports: [TypeOrmModule.forFeature([IpWhitelistEntry])],
  controllers: [IpWhitelistController],
  providers: [IpWhitelistRepository, IpAccessService, IpWhitelistService, IpWhitelistGuard],
  // Exported for the global IpWhitelistGuard registered in AppModule.
  exports: [IpWhitelistGuard],
})
export class IpWhitelistModule {}
