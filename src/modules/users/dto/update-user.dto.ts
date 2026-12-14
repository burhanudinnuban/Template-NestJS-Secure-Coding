import { ApiPropertyOptional, PartialType, PickType } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import { msg } from '../../../common/validation/validation-message.js';
import { CreateUserDto } from './create-user.dto.js';

/**
 * E-mail and password are intentionally NOT updatable here:
 * password changes go through `POST /auth/change-password` (requires the current password).
 */
export class UpdateUserDto extends PartialType(
  PickType(CreateUserDto, ['fullName', 'role', 'preferredLanguage'] as const),
) {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean(msg('isBoolean'))
  isActive?: boolean;
}
