import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto.js';
import { toBoolean } from '../../../common/validation/transformers.js';
import { msg } from '../../../common/validation/validation-message.js';

export class QueryUsersDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Only users that have this role' })
  @IsOptional()
  @IsUUID('all', msg('isUUID'))
  roleId?: string;

  @ApiPropertyOptional({ type: Boolean })
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean(msg('isBoolean'))
  isActive?: boolean;
}
