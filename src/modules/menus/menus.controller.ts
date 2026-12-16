import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, ReqMeta } from '../../common/decorators/index.js';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import { ApiDataResponse } from '../../common/swagger/api-response.decorators.js';
import {
  Authenticated,
  RequirePermissions,
} from '../access-control/decorators/access-policy.decorator.js';
import { CreateMenuDto } from './dto/create-menu.dto.js';
import { MenuNodeDto, MenuResponseDto } from './dto/menu-response.dto.js';
import { QueryMenusDto } from './dto/query-menus.dto.js';
import { UpdateMenuDto } from './dto/update-menu.dto.js';
import { MenuPermissions } from './menus.permissions.js';
import { MenusService } from './menus.service.js';

@ApiTags('Menus')
@Controller({ path: 'menus', version: '1' })
export class MenusController {
  constructor(private readonly menusService: MenusService) {}

  /** Header menu of the public website. */
  @Public()
  @Get('public')
  @ApiDataResponse(MenuNodeDto, { isArray: true })
  async publicNavigation(): Promise<MenuNodeDto[]> {
    const nodes = await this.menusService.getPublicNavigation();
    return nodes.map((node) => MenuNodeDto.fromNode(node));
  }

  /** Sidebar of the signed-in user, filtered by their roles and permissions. */
  @Authenticated()
  @Get('navigation')
  @ApiCookieAuth()
  @ApiBearerAuth()
  @ApiDataResponse(MenuNodeDto, { isArray: true })
  async navigation(@CurrentUser() user: AuthenticatedUser): Promise<MenuNodeDto[]> {
    const nodes = await this.menusService.getDashboardNavigation(user);
    return nodes.map((node) => MenuNodeDto.fromNode(node));
  }

  @RequirePermissions(MenuPermissions.READ)
  @Get()
  @ApiCookieAuth()
  @ApiBearerAuth()
  @ApiDataResponse(MenuResponseDto, { isArray: true })
  async list(@Query() query: QueryMenusDto): Promise<MenuResponseDto[]> {
    const menus = await this.menusService.list(query.area);
    return menus.map((menu) => MenuResponseDto.fromEntity(menu));
  }

  @RequirePermissions(MenuPermissions.MANAGE)
  @Post()
  @ApiCookieAuth()
  @ApiBearerAuth()
  @ApiDataResponse(MenuResponseDto, { status: HttpStatus.CREATED })
  async create(
    @Body() dto: CreateMenuDto,
    @CurrentUser() actor: AuthenticatedUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<MenuResponseDto> {
    return MenuResponseDto.fromEntity(await this.menusService.create(dto, actor, meta));
  }

  @RequirePermissions(MenuPermissions.MANAGE)
  @Patch(':id')
  @ApiCookieAuth()
  @ApiBearerAuth()
  @ApiDataResponse(MenuResponseDto)
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMenuDto,
    @CurrentUser() actor: AuthenticatedUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<MenuResponseDto> {
    return MenuResponseDto.fromEntity(await this.menusService.update(id, dto, actor, meta));
  }

  @RequirePermissions(MenuPermissions.MANAGE)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiCookieAuth()
  @ApiBearerAuth()
  @ApiNoContentResponse()
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.menusService.remove(id, actor, meta);
  }
}
