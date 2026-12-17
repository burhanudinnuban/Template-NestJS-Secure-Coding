import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { msg } from '#common/validation/validation-message.js';

export const MAX_PAGE_SIZE = 100;

/**
 * Base query DTO for list endpoints. Extend it in each module:
 *
 *   export class QueryUsersDto extends PaginationQueryDto { ...extra filters }
 *
 * The page size is capped (MAX_PAGE_SIZE) to protect the database from huge queries.
 */
export class PaginationQueryDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @Type(() => Number)
  @IsInt(msg('isInt'))
  @Min(1, msg('min'))
  page: number = 1;

  @ApiPropertyOptional({ minimum: 1, maximum: MAX_PAGE_SIZE, default: 20 })
  @Type(() => Number)
  @IsInt(msg('isInt'))
  @Min(1, msg('min'))
  @Max(MAX_PAGE_SIZE, msg('max'))
  limit: number = 20;

  @ApiPropertyOptional({ maxLength: 100, description: 'Free-text search' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString(msg('isString'))
  @MaxLength(100, msg('maxLength'))
  search?: string;

  get skip(): number {
    return (this.page - 1) * this.limit;
  }
}
