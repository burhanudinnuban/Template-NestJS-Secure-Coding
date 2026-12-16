import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsISO8601, IsOptional, IsTimeZone } from 'class-validator';
import { msg } from '../../../common/validation/validation-message.js';
import type { ApiTrafficReport } from '../analytics/api-analytics.service.js';

const ISO_DATE_TIME = { strict: true, strictSeparator: true } as const;

export class QueryApiTrafficDto {
  @ApiPropertyOptional({ format: 'date-time', description: 'Default: 24 hours before `to`' })
  @IsOptional()
  @IsISO8601(ISO_DATE_TIME, msg('isISO8601'))
  from?: string;

  @ApiPropertyOptional({
    format: 'date-time',
    description: 'Default: now. At most 31 days after `from`',
  })
  @IsOptional()
  @IsISO8601(ISO_DATE_TIME, msg('isISO8601'))
  to?: string;

  @ApiPropertyOptional({
    example: 'Asia/Jakarta',
    default: 'UTC',
    description: 'Time zone of the buckets',
  })
  @IsOptional()
  @IsTimeZone(msg('isTimeZone'))
  timezone?: string;
}

class TrafficOverviewDto {
  @ApiProperty() total: number;
  @ApiProperty({ description: 'HTTP 5xx' }) serverErrors: number;
  @ApiProperty({ description: 'HTTP 4xx' }) clientErrors: number;
  @ApiProperty() avgMs: number;
  @ApiProperty({ description: '95th percentile duration' }) p95Ms: number;
  @ApiProperty() uniqueIps: number;
  @ApiProperty() uniqueUsers: number;
}

class TrafficBucketDto {
  @ApiProperty({ description: 'Local time of the requested zone', example: '2026-12-16T13:00:00' })
  bucket: string;
  @ApiProperty() total: number;
  @ApiProperty() serverErrors: number;
  @ApiProperty() clientErrors: number;
  @ApiProperty() avgMs: number;
}

class TrafficEndpointDto {
  @ApiProperty() method: string;
  @ApiProperty({ example: '/api/v1/users/:id' }) route: string;
  @ApiProperty() total: number;
  @ApiProperty() serverErrors: number;
  @ApiProperty() clientErrors: number;
  @ApiProperty() avgMs: number;
  @ApiProperty() p95Ms: number;
}

class TrafficStatusDto {
  @ApiProperty() statusCode: number;
  @ApiProperty() total: number;
}

class TrafficErrorCodeDto {
  @ApiProperty() errorCode: string;
  @ApiProperty() total: number;
}

class TrafficIpDto {
  @ApiProperty() ip: string;
  @ApiProperty() total: number;
  @ApiProperty({ description: 'HTTP 4xx + 5xx' }) errors: number;
  @ApiProperty({ description: 'Distinct signed-in users' }) users: number;
  @ApiProperty({ type: String, format: 'date-time' }) lastSeenAt: Date;
}

class TrafficUserDto {
  @ApiProperty({ format: 'uuid' }) userId: string;
  @ApiProperty({ type: String, nullable: true }) email: string | null;
  @ApiProperty({ type: String, nullable: true }) fullName: string | null;
  @ApiProperty() total: number;
  @ApiProperty() errors: number;
}

export class ApiTrafficReportDto {
  @ApiProperty({ type: String, format: 'date-time' }) from: Date;
  @ApiProperty({ type: String, format: 'date-time' }) to: Date;
  @ApiProperty({ enum: ['hour', 'day'] }) interval: 'hour' | 'day';
  @ApiProperty() timezone: string;
  @ApiProperty({ type: TrafficOverviewDto }) overview: TrafficOverviewDto;
  @ApiProperty({ type: [TrafficBucketDto] }) timeseries: TrafficBucketDto[];
  @ApiProperty({ type: [TrafficEndpointDto] }) endpoints: TrafficEndpointDto[];
  @ApiProperty({ type: [TrafficStatusDto] }) statusCodes: TrafficStatusDto[];
  @ApiProperty({ type: [TrafficErrorCodeDto] }) errorCodes: TrafficErrorCodeDto[];
  @ApiProperty({ type: [TrafficIpDto] }) topIps: TrafficIpDto[];
  @ApiProperty({ type: [TrafficUserDto] }) topUsers: TrafficUserDto[];

  static from(report: ApiTrafficReport): ApiTrafficReportDto {
    return { ...report };
  }
}
