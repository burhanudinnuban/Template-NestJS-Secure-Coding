import { ApiProperty } from '@nestjs/swagger';
import type { User } from '../../users/entities/user.entity.js';
import { UserResponseDto } from '../../users/dto/user-response.dto.js';
import type { IssuedTokens } from '../interfaces/token-payload.interface.js';

/**
 * Response of login/refresh. The tokens themselves are NOT in the body —
 * they are set as HttpOnly cookies.
 */
export class AuthSessionDto {
  @ApiProperty({ type: UserResponseDto }) user: UserResponseDto;
  @ApiProperty({ description: 'Access token lifetime in seconds' }) expiresIn: number;

  static from(user: User, tokens: IssuedTokens): AuthSessionDto {
    return { user: UserResponseDto.fromEntity(user), expiresIn: tokens.accessTokenExpiresIn };
  }
}
