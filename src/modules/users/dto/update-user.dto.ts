import { ApiPropertyOptional, PartialType, PickType } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import { IsOptionalNotNull } from '../../../common/validation/optional.js';
import { msg } from '../../../common/validation/validation-message.js';
import { CreateUserDto } from './create-user.dto.js';

/**
 * E-mail and password are intentionally NOT updatable here:
 * password changes go through `POST /auth/change-password` (requires the current password)
 * or the "forgot password" flow.
 */
export class UpdateUserDto extends PartialType(
  PickType(CreateUserDto, ['fullName', 'roleIds', 'preferredLanguage'] as const),
  { skipNullProperties: false },
) {
  @ApiPropertyOptional()
  @IsOptionalNotNull()
  @IsBoolean(msg('isBoolean'))
  isActive?: boolean;
}
