import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto.js';
import { toBoolean } from '../../../common/validation/transformers.js';
import { msg } from '../../../common/validation/validation-message.js';

/** `search` matches the label or the address. */
export class QueryIpWhitelistDto extends PaginationQueryDto {
  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean(msg('isBoolean'))
  isActive?: boolean;
}
