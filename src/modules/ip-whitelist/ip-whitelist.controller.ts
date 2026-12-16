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
import { formatIpAddress, parseIpAddress } from '../../common/security/ip-address.util.js';
import {
  ApiDataResponse,
  ApiPaginatedResponse,
} from '../../common/swagger/api-response.decorators.js';
import { RequirePermissions } from '../access-control/decorators/access-policy.decorator.js';
import { CreateIpWhitelistEntryDto } from './dto/create-ip-whitelist-entry.dto.js';
import {
  CurrentIpResponseDto,
  IpWhitelistEntryResponseDto,
} from './dto/ip-whitelist-entry-response.dto.js';
import { QueryIpWhitelistDto } from './dto/query-ip-whitelist.dto.js';
import { UpdateIpWhitelistEntryDto } from './dto/update-ip-whitelist-entry.dto.js';
import { IpAccessService } from './ip-access.service.js';
import { IpWhitelistPermissions } from './ip-whitelist.permissions.js';
import { IpWhitelistService } from './ip-whitelist.service.js';

/**
 * Database part of the IP allow-list. The master list (IP_WHITELIST_MASTER) is read-only here:
 * it is configured in the environment only.
 */
@ApiTags('IP Whitelist')
@ApiCookieAuth()
@ApiBearerAuth()
@Controller({ path: 'ip-whitelist', version: '1' })
export class IpWhitelistController {
  constructor(
    private readonly service: IpWhitelistService,
    private readonly ipAccess: IpAccessService,
  ) {}

  /** The caller's own IP and why it is allowed — helps administrators avoid locking themselves out. */
  @RequirePermissions(IpWhitelistPermissions.READ)
  @Get('current')
  @ApiDataResponse(CurrentIpResponseDto)
  async current(@ReqMeta() meta: RequestMeta): Promise<CurrentIpResponseDto> {
    const address = parseIpAddress(meta.ip);
    return {
      ip: address ? formatIpAddress(address) : null,
      enabled: this.ipAccess.enabled,
      source: await this.ipAccess.check(meta.ip),
      master: [...this.ipAccess.masterEntries],
    };
  }

  @RequirePermissions(IpWhitelistPermissions.READ)
  @Get()
  @ApiPaginatedResponse(IpWhitelistEntryResponseDto)
  async list(
    @Query() query: QueryIpWhitelistDto,
  ): Promise<PaginatedResult<IpWhitelistEntryResponseDto>> {
    const now = new Date();
    const result = await this.service.list(query);
    return result.map((entry) => IpWhitelistEntryResponseDto.fromEntity(entry, now));
  }

  @RequirePermissions(IpWhitelistPermissions.READ)
  @Get(':id')
  @ApiDataResponse(IpWhitelistEntryResponseDto)
  async getOne(@Param('id', ParseUUIDPipe) id: string): Promise<IpWhitelistEntryResponseDto> {
    return IpWhitelistEntryResponseDto.fromEntity(await this.service.getById(id));
  }

  @RequirePermissions(IpWhitelistPermissions.MANAGE)
  @Post()
  @ApiDataResponse(IpWhitelistEntryResponseDto, { status: HttpStatus.CREATED })
  async create(
    @Body() dto: CreateIpWhitelistEntryDto,
    @CurrentUser() actor: AuthenticatedUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<IpWhitelistEntryResponseDto> {
    return IpWhitelistEntryResponseDto.fromEntity(await this.service.create(dto, actor, meta));
  }

  @RequirePermissions(IpWhitelistPermissions.MANAGE)
  @Patch(':id')
  @ApiDataResponse(IpWhitelistEntryResponseDto)
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateIpWhitelistEntryDto,
    @CurrentUser() actor: AuthenticatedUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<IpWhitelistEntryResponseDto> {
    return IpWhitelistEntryResponseDto.fromEntity(await this.service.update(id, dto, actor, meta));
  }

  @RequirePermissions(IpWhitelistPermissions.MANAGE)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.service.remove(id, actor, meta);
  }
}
