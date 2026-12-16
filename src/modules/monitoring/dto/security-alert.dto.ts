import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto.js';
import { msg } from '../../../common/validation/validation-message.js';
import {
  ALERT_SEVERITIES,
  ALERT_STATUSES,
  ALERT_SUBJECT_TYPES,
  type AlertSeverity,
  type AlertStatus,
  type AlertSubjectType,
  type SecurityAlert,
} from '../entities/security-alert.entity.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class QuerySecurityAlertsDto extends OmitType(PaginationQueryDto, ['search'] as const) {
  @ApiPropertyOptional({ enum: ALERT_STATUSES })
  @IsOptional()
  @IsIn(ALERT_STATUSES, msg('isIn'))
  status?: AlertStatus;

  @ApiPropertyOptional({ description: 'Only alerts that are not resolved (ignored with `status`)' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean(msg('isBoolean'))
  active?: boolean;

  @ApiPropertyOptional({ enum: ALERT_SEVERITIES })
  @IsOptional()
  @IsIn(ALERT_SEVERITIES, msg('isIn'))
  severity?: AlertSeverity;

  @ApiPropertyOptional({ example: 'auth.brute-force' })
  @IsOptional()
  @IsString(msg('isString'))
  @MaxLength(64, msg('maxLength'))
  @Matches(/^[a-z][a-z.-]*$/, msg('matches'))
  rule?: string;

  @ApiPropertyOptional({ description: 'IP address, user id or e-mail hash' })
  @IsOptional()
  @Transform(trim)
  @IsString(msg('isString'))
  @MaxLength(128, msg('maxLength'))
  subject?: string;

  // Mapped types copy properties, not getters — redeclare it.
  override get skip(): number {
    return (this.page - 1) * this.limit;
  }
}

export class UpdateSecurityAlertDto {
  @ApiProperty({ enum: ['acknowledged', 'resolved'] })
  @IsIn(['acknowledged', 'resolved'], msg('isIn'))
  status: 'acknowledged' | 'resolved';

  @ApiPropertyOptional({ maxLength: 500, description: 'What was done / why it is harmless' })
  @IsOptional()
  @Transform(trim)
  @IsString(msg('isString'))
  @MaxLength(500, msg('maxLength'))
  note?: string;
}

export class SecurityAlertResponseDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty({ example: 'auth.brute-force' }) rule: string;
  @ApiProperty({ enum: ALERT_SEVERITIES }) severity: AlertSeverity;
  @ApiProperty({ enum: ALERT_STATUSES }) status: AlertStatus;
  @ApiProperty({ enum: ALERT_SUBJECT_TYPES }) subjectType: AlertSubjectType;
  @ApiProperty() subject: string;
  @ApiProperty({ type: String, nullable: true, description: 'E-mail when the subject is a user' })
  subjectLabel: string | null;
  @ApiProperty({ type: Object }) details: Record<string, unknown>;
  @ApiProperty() occurrences: number;
  @ApiProperty({ type: String, format: 'date-time' }) firstSeenAt: Date;
  @ApiProperty({ type: String, format: 'date-time' }) lastSeenAt: Date;
  @ApiProperty({ type: String, nullable: true }) handledBy: string | null;
  @ApiProperty({ type: String, nullable: true }) handledByName: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) handledAt: Date | null;
  @ApiProperty({ type: String, nullable: true }) note: string | null;

  static fromEntity(
    alert: SecurityAlert,
    users?: Map<string, { email: string; fullName: string }>,
  ): SecurityAlertResponseDto {
    return {
      id: alert.id,
      rule: alert.rule,
      severity: alert.severity,
      status: alert.status,
      subjectType: alert.subjectType,
      subject: alert.subject,
      subjectLabel:
        alert.subjectType === 'user' ? (users?.get(alert.subject)?.email ?? null) : null,
      details: alert.details,
      occurrences: alert.occurrences,
      firstSeenAt: alert.firstSeenAt,
      lastSeenAt: alert.lastSeenAt,
      handledBy: alert.handledBy,
      handledByName: alert.handledBy ? (users?.get(alert.handledBy)?.fullName ?? null) : null,
      handledAt: alert.handledAt,
      note: alert.note,
    };
  }
}

class AlertSeverityCountsDto {
  @ApiProperty() low: number;
  @ApiProperty() medium: number;
  @ApiProperty() high: number;
  @ApiProperty() critical: number;
}

export class SecurityAlertSummaryDto {
  @ApiProperty({ description: 'Not resolved (open + acknowledged)' }) active: number;
  @ApiProperty() open: number;
  @ApiProperty({ type: AlertSeverityCountsDto }) bySeverity: AlertSeverityCountsDto;
}
