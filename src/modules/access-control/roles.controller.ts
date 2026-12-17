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
} from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { I18n, I18nContext } from 'nestjs-i18n';
import { CurrentUser, ReqMeta } from '../../common/decorators/index.js';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import { ApiDataResponse } from '../../common/swagger/api-response.decorators.js';
import { MenuPermissions } from '../menus/menus.permissions.js';
import { UserPermissions } from '../users/users.permissions.js';
import { RequireAnyPermission, RequirePermissions } from './decorators/access-policy.decorator.js';
import { CreateRoleDto } from './dto/create-role.dto.js';
import { PermissionGroupDto } from './dto/permission-group.dto.js';
import { RoleResponseDto, RoleSummaryDto } from './dto/role-response.dto.js';
import { UpdateRoleDto } from './dto/update-role.dto.js';
import { isSuperadminOnly, PERMISSION_GROUPS } from './permission-catalog.js';
import { RolePermissions } from './roles.permissions.js';
import { RolesService } from './roles.service.js';

@ApiTags('Roles & permissions')
@ApiCookieAuth()
@ApiBearerAuth()
@Controller({ path: 'roles', version: '1' })
export class RolesController {
  constructor(private readonly rolesService: RolesService) {}

  @Get()
  @RequirePermissions(RolePermissions.READ)
  @ApiDataResponse(RoleResponseDto, { isArray: true })
  async list(): Promise<RoleResponseDto[]> {
    const roles = await this.rolesService.list();
    return roles.map(({ role, userCount }) => RoleResponseDto.fromRole(role, userCount));
  }

  /**
   * id/code/name of every role, e.g. to choose who sees a menu. Showing a menu to a role
   * grants nothing, so — unlike `assignable` — this list is not limited to the caller's
   * privileges; it also reveals no permissions or user counts (least privilege).
   */
  @Get('options')
  @RequireAnyPermission(RolePermissions.READ, MenuPermissions.MANAGE)
  @ApiDataResponse(RoleSummaryDto, { isArray: true })
  async options(): Promise<RoleSummaryDto[]> {
    const roles = await this.rolesService.listAll();
    return roles.map((role) => RoleSummaryDto.fromEntity(role));
  }

  /** Roles the current user may assign when creating/editing users. */
  @Get('assignable')
  @RequireAnyPermission(UserPermissions.CREATE, UserPermissions.UPDATE)
  @ApiDataResponse(RoleSummaryDto, { isArray: true })
  async assignable(@CurrentUser() actor: AuthenticatedUser): Promise<RoleSummaryDto[]> {
    const roles = await this.rolesService.listAssignable(actor);
    return roles.map((role) => RoleSummaryDto.fromEntity(role));
  }

  @Get(':id')
  @RequirePermissions(RolePermissions.READ)
  @ApiDataResponse(RoleResponseDto)
  async getById(@Param('id', ParseUUIDPipe) id: string): Promise<RoleResponseDto> {
    const { role, userCount } = await this.rolesService.getWithUsage(id);
    return RoleResponseDto.fromRole(role, userCount);
  }

  @Post()
  @RequirePermissions(RolePermissions.MANAGE)
  @ApiDataResponse(RoleResponseDto, { status: HttpStatus.CREATED })
  async create(
    @Body() dto: CreateRoleDto,
    @CurrentUser() actor: AuthenticatedUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<RoleResponseDto> {
    return RoleResponseDto.fromRole(await this.rolesService.create(dto, actor, meta), 0);
  }

  @Patch(':id')
  @RequirePermissions(RolePermissions.MANAGE)
  @ApiDataResponse(RoleResponseDto)
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRoleDto,
    @CurrentUser() actor: AuthenticatedUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<RoleResponseDto> {
    await this.rolesService.update(id, dto, actor, meta);
    const { role, userCount } = await this.rolesService.getWithUsage(id);
    return RoleResponseDto.fromRole(role, userCount);
  }

  @Delete(':id')
  @RequirePermissions(RolePermissions.MANAGE)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.rolesService.remove(id, actor, meta);
  }
}

@ApiTags('Roles & permissions')
@ApiCookieAuth()
@ApiBearerAuth()
@Controller({ path: 'permissions', version: '1' })
export class PermissionsController {
  /** The permission catalog, grouped by module, with labels in the request language. */
  @Get()
  @RequireAnyPermission(RolePermissions.READ, MenuPermissions.READ)
  @ApiDataResponse(PermissionGroupDto, { isArray: true })
  list(@I18n() i18n: I18nContext): PermissionGroupDto[] {
    const translate = (key: string): string => {
      const value: unknown = i18n.t(key);
      return typeof value === 'string' ? value : key;
    };
    return Object.entries(PERMISSION_GROUPS).map(([group, permissions]) => ({
      group,
      label: translate(`permissions.${group}.label`),
      permissions: Object.values(permissions).map((code: string) => ({
        code,
        label: translate(`permissions.${group}.actions.${code.slice(group.length + 1)}`),
        superadminOnly: isSuperadminOnly(code),
      })),
    }));
  }
}
