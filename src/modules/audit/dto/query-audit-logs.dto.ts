import { ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto.js';
import { msg } from '../../../common/validation/validation-message.js';
import { AuditAction } from '../audit-action.enum.js';

export class QueryAuditLogsDto extends OmitType(PaginationQueryDto, ['search'] as const) {
  @ApiPropertyOptional({ enum: AuditAction })
  @IsOptional()
  @IsEnum(AuditAction, msg('isEnum'))
  action?: AuditAction;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('all', msg('isUUID'))
  actorId?: string;

  // Mapped types copy properties, not getters — redeclare it.
  override get skip(): number {
    return (this.page - 1) * this.limit;
  }
}
