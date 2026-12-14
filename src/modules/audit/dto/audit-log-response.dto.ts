import { ApiProperty } from '@nestjs/swagger';
import type { AuditLog } from '../entities/audit-log.entity.js';

export class AuditLogResponseDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty() action: string;
  @ApiProperty({ type: String, nullable: true }) actorId: string | null;
  @ApiProperty({ type: String, nullable: true }) targetType: string | null;
  @ApiProperty({ type: String, nullable: true }) targetId: string | null;
  @ApiProperty({ type: String, nullable: true }) ip: string | null;
  @ApiProperty({ type: String, nullable: true }) userAgent: string | null;
  @ApiProperty({ type: String, nullable: true }) requestId: string | null;
  @ApiProperty({ type: Object }) metadata: Record<string, unknown>;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt: Date;

  static fromEntity(log: AuditLog): AuditLogResponseDto {
    return {
      id: log.id,
      action: log.action,
      actorId: log.actorId,
      targetType: log.targetType,
      targetId: log.targetId,
      ip: log.ip,
      userAgent: log.userAgent,
      requestId: log.requestId,
      metadata: log.metadata,
      createdAt: log.createdAt,
    };
  }
}
