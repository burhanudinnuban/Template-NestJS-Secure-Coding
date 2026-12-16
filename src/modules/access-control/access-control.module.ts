import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccessControlService } from './access-control.service.js';
import { Role } from './entities/role.entity.js';
import { PermissionsGuard } from './guards/permissions.guard.js';
import { PermissionsController, RolesController } from './roles.controller.js';
import { RolesRepository } from './roles.repository.js';
import { RolesService } from './roles.service.js';

/**
 * Role-based access control (RBAC):
 *   permission catalog (code) + roles (database, editable) + access resolution + guard.
 * See docs/ARCHITECTURE.md ("Otorisasi / RBAC").
 */
@Module({
  imports: [TypeOrmModule.forFeature([Role])],
  controllers: [RolesController, PermissionsController],
  providers: [RolesRepository, RolesService, AccessControlService, PermissionsGuard],
  exports: [RolesService, AccessControlService, PermissionsGuard],
})
export class AccessControlModule {}
