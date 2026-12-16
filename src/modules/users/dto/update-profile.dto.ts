import { PartialType, PickType } from '@nestjs/swagger';
import { CreateUserDto } from './create-user.dto.js';

/** What users may change on their OWN account (`PATCH /auth/me`). Never roles or status. */
export class UpdateProfileDto extends PartialType(
  PickType(CreateUserDto, ['fullName', 'preferredLanguage'] as const),
  { skipNullProperties: false },
) {}
