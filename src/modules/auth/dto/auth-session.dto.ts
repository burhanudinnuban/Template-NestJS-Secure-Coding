import { ApiProperty } from '@nestjs/swagger';
import type { UserAccess } from '#modules/access-control/effective-access.js';
import type { User } from '#modules/users/entities/user.entity.js';
import type { IssuedTokens } from '../interfaces/token-payload.interface.js';
import { CurrentUserDto } from './current-user.dto.js';

/**
 * Response of login/refresh. The tokens themselves are NOT in the body —
 * they are set as HttpOnly cookies.
 */
export class AuthSessionDto {
  @ApiProperty({ type: CurrentUserDto }) user: CurrentUserDto;
  @ApiProperty({ description: 'Access token lifetime in seconds' }) expiresIn: number;

  static from(user: User, access: UserAccess, tokens: IssuedTokens): AuthSessionDto {
    return { user: CurrentUserDto.from(user, access), expiresIn: tokens.accessTokenExpiresIn };
  }
}
