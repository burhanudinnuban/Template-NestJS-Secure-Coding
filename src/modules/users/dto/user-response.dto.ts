import { ApiProperty } from '@nestjs/swagger';
import { RoleSummaryDto } from '#modules/access-control/dto/role-response.dto.js';
import type { User } from '../entities/user.entity.js';

/**
 * Output DTO. Entities are NEVER returned directly: mapping field by field
 * guarantees that sensitive columns (e.g. `passwordHash`) can never leak.
 */
export class UserResponseDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty() email: string;
  @ApiProperty() fullName: string;
  @ApiProperty({ type: [RoleSummaryDto] }) roles: RoleSummaryDto[];
  @ApiProperty() isActive: boolean;
  @ApiProperty({ example: 'id' }) preferredLanguage: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) lastLoginAt: Date | null;
  @ApiProperty({ description: 'Two-factor authentication (authenticator app) is set up' })
  mfaEnabled: boolean;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt: Date;
  @ApiProperty({ type: String, format: 'date-time' }) updatedAt: Date;

  /** `user.roles` must be loaded (repository methods of this module always load them). */
  static fromEntity(user: User): UserResponseDto {
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- an unloaded TypeORM relation is undefined at runtime
      roles: [...(user.roles ?? [])]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((role) => RoleSummaryDto.fromEntity(role)),
      isActive: user.isActive,
      preferredLanguage: user.preferredLanguage,
      lastLoginAt: user.lastLoginAt,
      mfaEnabled: user.mfaEnabledAt !== null,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }
}
