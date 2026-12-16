import { ApiProperty } from '@nestjs/swagger';
import type { User } from '../../users/entities/user.entity.js';
import { UserResponseDto } from '../../users/dto/user-response.dto.js';

/**
 * The signed-in user plus their effective permissions. The frontend uses `permissions` to
 * show/hide UI — purely cosmetic: the API checks every request again.
 */
export class CurrentUserDto extends UserResponseDto {
  @ApiProperty({ type: [String], example: ['files.read', 'files.write'] })
  permissions: string[];

  static from(user: User, access: { permissions: readonly string[] }): CurrentUserDto {
    return Object.assign(UserResponseDto.fromEntity(user), {
      permissions: [...access.permissions],
    });
  }
}
