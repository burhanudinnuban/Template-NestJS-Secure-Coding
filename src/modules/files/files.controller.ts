import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser, ReqMeta, RequestTimeout } from '../../common/decorators/index.js';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto.js';
import type { PaginatedResult } from '../../common/dto/paginated-result.js';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface.js';
import type { RequestMeta } from '../../common/interfaces/request-meta.interface.js';
import { buildContentDisposition } from '../../common/security/file-name.util.js';
import {
  ApiDataResponse,
  ApiPaginatedResponse,
} from '../../common/swagger/api-response.decorators.js';
import { RequirePermissions } from '../access-control/decorators/access-policy.decorator.js';
import { FileResponseDto } from './dto/file-response.dto.js';
import { FilePermissions } from './files.permissions.js';
import { FilesService } from './files.service.js';
import type { UploadedFileInput } from './interfaces/uploaded-file.interface.js';

@ApiTags('Files')
@ApiCookieAuth()
@ApiBearerAuth()
@Controller({ path: 'files', version: '1' })
export class FilesController {
  constructor(private readonly filesService: FilesService) {}

  @Post()
  @RequirePermissions(FilePermissions.WRITE)
  @RequestTimeout(120_000)
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiDataResponse(FileResponseDto, { status: HttpStatus.CREATED })
  async upload(
    @UploadedFile() file: UploadedFileInput | undefined,
    @CurrentUser() user: AuthenticatedUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<FileResponseDto> {
    return FileResponseDto.fromEntity(await this.filesService.upload(file, user, meta));
  }

  @Get()
  @RequirePermissions(FilePermissions.READ)
  @ApiPaginatedResponse(FileResponseDto)
  async list(
    @Query() query: PaginationQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<PaginatedResult<FileResponseDto>> {
    const result = await this.filesService.list(query, user);
    return result.map((file) => FileResponseDto.fromEntity(file));
  }

  @Get(':id')
  @RequirePermissions(FilePermissions.READ)
  @ApiDataResponse(FileResponseDto)
  async getById(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<FileResponseDto> {
    return FileResponseDto.fromEntity(await this.filesService.getById(id, user));
  }

  /** Streams the file through the API, so access control is always enforced. */
  @Get(':id/download')
  @RequirePermissions(FilePermissions.READ)
  @RequestTimeout(120_000)
  @Header('Cache-Control', 'private, no-store')
  @ApiProduces('application/octet-stream')
  async download(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<StreamableFile> {
    const { file, stream } = await this.filesService.download(id, user, meta);
    return new StreamableFile(stream, {
      type: file.mimeType,
      length: file.sizeBytes,
      disposition: buildContentDisposition(file.originalName),
    });
  }

  @Delete(':id')
  @RequirePermissions(FilePermissions.WRITE)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    await this.filesService.remove(id, user, meta);
  }
}
