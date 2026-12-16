import { ApiProperty } from '@nestjs/swagger';
import type { AuditActor, AuditIntegrityReport } from '../audit.service.js';
import type { AuditLog } from '../entities/audit-log.entity.js';

export class AuditActorDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty() email: string;
  @ApiProperty() fullName: string;
  @ApiProperty({ description: 'The account was deleted since' }) deleted: boolean;
}

export class AuditLogResponseDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty() action: string;
  @ApiProperty({ type: String, nullable: true }) actorId: string | null;
  @ApiProperty({ type: AuditActorDto, nullable: true }) actor: AuditActorDto | null;
  @ApiProperty({ type: String, nullable: true }) targetType: string | null;
  @ApiProperty({ type: String, nullable: true }) targetId: string | null;
  @ApiProperty({ type: String, nullable: true }) ip: string | null;
  @ApiProperty({ type: String, nullable: true }) userAgent: string | null;
  @ApiProperty({ type: String, nullable: true }) requestId: string | null;
  @ApiProperty({ type: Object }) metadata: Record<string, unknown>;
  @ApiProperty({ description: 'Protected by the integrity chain' }) sealed: boolean;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt: Date;

  static fromEntity(log: AuditLog, actors?: Map<string, AuditActor>): AuditLogResponseDto {
    return {
      id: log.id,
      action: log.action,
      actorId: log.actorId,
      actor: log.actorId ? (actors?.get(log.actorId) ?? null) : null,
      targetType: log.targetType,
      targetId: log.targetId,
      ip: log.ip,
      userAgent: log.userAgent,
      requestId: log.requestId,
      metadata: log.metadata,
      sealed: log.hash !== null,
      createdAt: log.createdAt,
    };
  }
}

export class AuditBrokenRecordDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty() seq: string;
  @ApiProperty({ enum: ['chain-link', 'content'] }) reason: 'chain-link' | 'content';
}

export class AuditIntegrityReportDto {
  @ApiProperty({ description: 'No sealed record was changed, removed or re-ordered' })
  valid: boolean;
  @ApiProperty() sealedRecords: number;
  @ApiProperty({ description: 'Records without a seal (older than sealing, or older release)' })
  unsealedRecords: number;
  @ApiProperty({ type: AuditBrokenRecordDto, nullable: true })
  firstBrokenRecord: AuditBrokenRecordDto | null;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Seal of the newest record — store a copy elsewhere to detect a removed tail',
  })
  headHash: string | null;
  @ApiProperty({ type: String, format: 'date-time' }) verifiedAt: Date;

  static from(report: AuditIntegrityReport): AuditIntegrityReportDto {
    return { ...report };
  }
}
