import { ApiProperty } from '@nestjs/swagger';
import type { IpWhitelistEntry } from '../entities/ip-whitelist-entry.entity.js';

export class IpWhitelistEntryResponseDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty({ example: '203.0.113.0/24' }) cidr: string;
  @ApiProperty() label: string;
  @ApiProperty({ type: String, nullable: true }) description: string | null;
  @ApiProperty() isActive: boolean;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) expiresAt: Date | null;
  @ApiProperty({ description: 'True when the entry has an expiry time that has passed' })
  expired: boolean;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt: Date;
  @ApiProperty({ type: String, format: 'date-time' }) updatedAt: Date;

  static fromEntity(entry: IpWhitelistEntry, now = new Date()): IpWhitelistEntryResponseDto {
    return {
      id: entry.id,
      cidr: entry.cidr,
      label: entry.label,
      description: entry.description,
      isActive: entry.isActive,
      expiresAt: entry.expiresAt,
      expired: entry.expiresAt !== null && entry.expiresAt.getTime() <= now.getTime(),
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
    };
  }
}

export const IP_ACCESS_SOURCES = ['master', 'database', 'disabled'] as const;
export type IpAccessSource = (typeof IP_ACCESS_SOURCES)[number];

/** How the CURRENT request was allowed — shown on the administration page. */
export class CurrentIpResponseDto {
  @ApiProperty({ type: String, nullable: true, example: '203.0.113.7' }) ip: string | null;
  @ApiProperty() enabled: boolean;
  @ApiProperty({
    enum: IP_ACCESS_SOURCES,
    nullable: true,
    description:
      'master = IP_WHITELIST_MASTER (.env), database = an entry, disabled = feature off, ' +
      'null = no longer allowed (the list changed after this request was accepted)',
  })
  source: IpAccessSource | null;
  @ApiProperty({ type: [String], description: 'Master list from the environment (read-only)' })
  master: string[];
}
