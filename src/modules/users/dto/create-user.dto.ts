import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsNotEmpty, IsString, IsStrongPassword, MaxLength } from 'class-validator';
import { IsOptionalNotNull } from '../../../common/validation/optional.js';
import { trim, trimLowercase } from '../../../common/validation/transformers.js';
import { msg } from '../../../common/validation/validation-message.js';
import { SUPPORTED_LANGUAGES } from '../../../infrastructure/i18n/app-i18n.module.js';
import { PASSWORD_MAX_LENGTH, PASSWORD_POLICY } from '../users.constants.js';
import { IsRoleIdList, MAX_ROLES_PER_USER } from './role-ids.validation.js';

/**
 * Input DTO. Only the properties declared here are accepted
 * (`whitelist` + `forbidNonWhitelisted` reject anything else -> no mass assignment).
 */
export class CreateUserDto {
  @ApiProperty({ example: 'budi.santoso@example.com', maxLength: 254 })
  @Transform(trimLowercase)
  @IsEmail({}, msg('isEmail'))
  @MaxLength(254, msg('maxLength'))
  email: string;

  @ApiProperty({ example: 'Budi Santoso', maxLength: 150 })
  @Transform(trim)
  @IsString(msg('isString'))
  @IsNotEmpty(msg('isNotEmpty'))
  @MaxLength(150, msg('maxLength'))
  fullName: string;

  @ApiProperty({
    format: 'password',
    description: 'Min. 12 characters with upper case, lower case, number and symbol',
  })
  @IsString(msg('isString'))
  @MaxLength(PASSWORD_MAX_LENGTH, msg('maxLength'))
  @IsStrongPassword(PASSWORD_POLICY, msg('isStrongPassword'))
  password: string;

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    maxItems: MAX_ROLES_PER_USER,
    description: 'Role ids (GET /roles/assignable). Default: the "user" role.',
  })
  @IsOptionalNotNull()
  @IsRoleIdList()
  roleIds?: string[];

  @ApiPropertyOptional({ enum: SUPPORTED_LANGUAGES, default: 'id' })
  @IsOptionalNotNull()
  @IsIn(SUPPORTED_LANGUAGES, msg('isIn'))
  preferredLanguage?: string;
}
