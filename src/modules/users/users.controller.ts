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
import { CurrentUser, ReqMeta } from '../../common/decorators/index.js';
import type { PaginatedResult } from '../../common/dto/paginated-result.js';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import {
  ApiDataResponse,
  ApiPaginatedResponse,
} from '../../common/swagger/api-response.decorators.js';
import { CreateUserDto } from './dto/create-user.dto.js';
import { QueryUsersDto } from './dto/query-users.dto.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import { UserResponseDto } from './dto/user-response.dto.js';
import { RequirePermissions } from '../access-control/decorators/access-policy.decorator.js';
import { UserPermissions } from './users.permissions.js';
import { UsersService } from './users.service.js';

/**
 * Controllers are thin: validate input (DTO), call the service, map the output.
 * No business logic and no database access here.
 */
@ApiTags('Users')
@ApiCookieAuth()
@ApiBearerAuth()
@Controller({ path: 'users', version: '1' })
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @RequirePermissions(UserPermissions.READ)
  @ApiPaginatedResponse(UserResponseDto)
  async list(@Query() query: QueryUsersDto): Promise<PaginatedResult<UserResponseDto>> {
    const result = await this.usersService.list(query);
    return result.map((user) => UserResponseDto.fromEntity(user));
  }

  @Get(':id')
  @RequirePermissions(UserPermissions.READ)
  @ApiDataResponse(UserResponseDto)
  async getById(@Param('id', ParseUUIDPipe) id: string): Promise<UserResponseDto> {
    return UserResponseDto.fromEntity(await this.usersService.getById(id));
  }

  @Post()
  @RequirePermissions(UserPermissions.CREATE)
  @ApiDataResponse(UserResponseDto, { status: HttpStatus.CREATED })
  async create(
    @Body() dto: CreateUserDto,
    @CurrentUser() actor: AuthenticatedUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<UserResponseDto> {
    return UserResponseDto.fromEntity(await this.usersService.create(dto, actor, meta));
  }

  @Patch(':id')
  @RequirePermissions(UserPermissions.UPDATE)
  @ApiDataResponse(UserResponseDto)
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() actor: AuthenticatedUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<UserResponseDto> {
    return UserResponseDto.fromEntity(await this.usersService.update(id, dto, actor, meta));
  }

  @Delete(':id')
  @RequirePermissions(UserPermissions.DELETE)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.usersService.remove(id, actor, meta);
  }

  /** Turns off the user's two-factor authentication (e.g. lost phone). */
  @Post(':id/mfa/reset')
  @RequirePermissions(UserPermissions.UPDATE)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'MFA turned off; every session of the user revoked' })
  async resetMfa(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.usersService.resetMfa(id, actor, meta);
  }
}
