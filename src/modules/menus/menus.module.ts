import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccessControlModule } from '#modules/access-control/access-control.module.js';
import { Menu } from './entities/menu.entity.js';
import { MenusController } from './menus.controller.js';
import { MenusRepository } from './menus.repository.js';
import { MenusService } from './menus.service.js';

/** Navigation menus (public website + dashboard sidebar), editable by administrators. */
@Module({
  imports: [TypeOrmModule.forFeature([Menu]), AccessControlModule],
  controllers: [MenusController],
  providers: [MenusService, MenusRepository],
})
export class MenusModule {}
