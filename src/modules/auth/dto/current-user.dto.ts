import { ApiProperty } from '@nestjs/swagger';
import type { User } from '#modules/users/entities/user.entity.js';
import { UserResponseDto } from '#modules/users/dto/user-response.dto.js';

/**
 * The signed-in user plus their effective permissions. The frontend uses `permissions` to
 * show/hide UI — purely cosmetic: the API checks every request again.
 */
export class CurrentUserDto extends UserResponseDto {
  @ApiProperty({ type: [String], example: ['files.read', 'files.write'] })
  permissions: string[];

  @ApiProperty({ description: 'A role of the user requires two-factor authentication' })
  mfaRequired: boolean;

  @ApiProperty({
    description:
      'Two-factor authentication must be set up first: until then `permissions` is empty',
  })
  mfaEnrollmentRequired: boolean;

  static from(
    user: User,
    access: {
      permissions: readonly string[];
      mfaRequired?: boolean;
      mfaEnrollmentRequired?: boolean;
    },
  ): CurrentUserDto {
    return Object.assign(UserResponseDto.fromEntity(user), {
      permissions: [...access.permissions],
      mfaRequired: access.mfaRequired ?? false,
      mfaEnrollmentRequired: access.mfaEnrollmentRequired ?? false,
    });
  }
}
