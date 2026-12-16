import { ApiPropertyOptional, IntersectionType, OmitType } from '@nestjs/swagger';
import {
  IsEnum,
  IsIP,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto.js';
import { msg } from '../../../common/validation/validation-message.js';
import { AuditAction } from '../audit-action.enum.js';

const ISO_DATE_TIME = { strict: true, strictSeparator: true } as const;

/** Filters shared by the list and the CSV export. */
export class AuditLogFilterDto {
  @ApiPropertyOptional({ enum: AuditAction })
  @IsOptional()
  @IsEnum(AuditAction, msg('isEnum'))
  action?: AuditAction;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('all', msg('isUUID'))
  actorId?: string;

  @ApiPropertyOptional({ example: 'user', maxLength: 64 })
  @IsOptional()
  @IsString(msg('isString'))
  @MaxLength(64, msg('maxLength'))
  @Matches(/^[a-z][a-z0-9-]*$/, msg('matches'))
  targetType?: string;

  @ApiPropertyOptional({ maxLength: 64 })
  @IsOptional()
  @IsString(msg('isString'))
  @MaxLength(64, msg('maxLength'))
  @Matches(/^[\w.:-]+$/, msg('matches'))
  targetId?: string;

  @ApiPropertyOptional({ example: '10.20.30.40' })
  @IsOptional()
  @IsIP(undefined, msg('isIP'))
  ip?: string;

  @ApiPropertyOptional({ format: 'date-time', description: 'From (inclusive)' })
  @IsOptional()
  @IsISO8601(ISO_DATE_TIME, msg('isISO8601'))
  from?: string;

  @ApiPropertyOptional({ format: 'date-time', description: 'To (exclusive)' })
  @IsOptional()
  @IsISO8601(ISO_DATE_TIME, msg('isISO8601'))
  to?: string;
}

export class QueryAuditLogsDto extends IntersectionType(
  OmitType(PaginationQueryDto, ['search'] as const),
  AuditLogFilterDto,
) {
  // Mapped types copy properties, not getters — redeclare it.
  override get skip(): number {
    return (this.page - 1) * this.limit;
  }
}
