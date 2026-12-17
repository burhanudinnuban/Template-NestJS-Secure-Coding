import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { IsOptionalNotNull } from '../../../common/validation/optional.js';
import { trim, trimLowercase } from '../../../common/validation/transformers.js';
import { msg } from '../../../common/validation/validation-message.js';
import { ALL_PERMISSIONS, type Permission } from '../permission-catalog.js';

/**
 * kebab-case: `site-manager`, `finance-2` (a hyphen must be followed by a letter/digit).
 * Written with a single quantifier so matching stays linear (no ReDoS).
 */
export const ROLE_CODE_PATTERN = /^[a-z](?:[a-z0-9]|-(?=[a-z0-9]))*$/;

export class CreateRoleDto {
  @ApiProperty({
    example: 'site-manager',
    maxLength: 50,
    description: 'Stable identifier (kebab-case). Cannot be changed later.',
  })
  @Transform(trimLowercase)
  @IsString(msg('isString'))
  @MaxLength(50, msg('maxLength'))
  @Matches(ROLE_CODE_PATTERN, msg('matches'))
  code: string;

  @ApiProperty({ example: 'Site Manager', maxLength: 100 })
  @Transform(trim)
  @IsString(msg('isString'))
  @IsNotEmpty(msg('isNotEmpty'))
  @MaxLength(100, msg('maxLength'))
  name: string;

  @ApiPropertyOptional({ type: String, maxLength: 255, nullable: true })
  @IsOptional()
  @Transform(trim)
  @IsString(msg('isString'))
  @MaxLength(255, msg('maxLength'))
  description?: string | null;

  @ApiProperty({
    type: [String],
    enum: ALL_PERMISSIONS,
    example: ['files.read', 'files.write'],
    description: 'Superadmin-only permissions are refused (ROLE_PERMISSION_RESERVED)',
  })
  @IsArray(msg('isArray'))
  @ArrayMaxSize(ALL_PERMISSIONS.length, msg('arrayMaxSize'))
  @ArrayUnique(msg('arrayUnique'))
  @IsIn(ALL_PERMISSIONS, msg('isIn', { each: true }))
  permissions: Permission[];

  @ApiPropertyOptional({
    default: false,
    description: 'Users with this role get no permission until they set up two-factor auth',
  })
  @IsOptionalNotNull()
  @IsBoolean(msg('isBoolean'))
  mfaRequired?: boolean;
}
