import { ApiProperty } from '@nestjs/swagger';
import { effectivePermissionsOf, grantsAllPermissions } from '../effective-access.js';
import type { Role } from '../entities/role.entity.js';

/** Short form used wherever roles are listed next to something else (users, menus). */
export class RoleSummaryDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty({ example: 'admin' }) code: string;
  @ApiProperty({ example: 'Administrator' }) name: string;

  static fromEntity(role: Role): RoleSummaryDto {
    return { id: role.id, code: role.code, name: role.name };
  }
}

export class RoleResponseDto extends RoleSummaryDto {
  @ApiProperty({ type: String, nullable: true }) description: string | null;
  @ApiProperty({ description: 'System roles cannot be deleted' }) isSystem: boolean;
  @ApiProperty({
    description: 'True for the superadmin role: every permission, now and in future',
  })
  grantsAllPermissions: boolean;
  @ApiProperty({ type: [String], description: 'Effective permission codes' })
  permissions: string[];
  @ApiProperty({ description: 'Users with this role must use two-factor authentication' })
  mfaRequired: boolean;
  @ApiProperty({ description: 'Number of users with this role' }) userCount: number;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt: Date;
  @ApiProperty({ type: String, format: 'date-time' }) updatedAt: Date;

  static fromRole(role: Role, userCount: number): RoleResponseDto {
    return Object.assign(RoleSummaryDto.fromEntity(role), {
      description: role.description,
      isSystem: role.isSystem,
      grantsAllPermissions: grantsAllPermissions(role),
      permissions: effectivePermissionsOf(role),
      mfaRequired: role.mfaRequired,
      userCount,
      createdAt: role.createdAt,
      updatedAt: role.updatedAt,
    });
  }
}
