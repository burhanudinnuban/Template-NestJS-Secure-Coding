import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { trimLowercase } from '../../../common/validation/transformers.js';
import { msg } from '../../../common/validation/validation-message.js';
import { PASSWORD_MAX_LENGTH } from '../../users/users.constants.js';

export class LoginDto {
  @ApiProperty({ example: 'admin@example.com' })
  @Transform(trimLowercase)
  @IsEmail({}, msg('isEmail'))
  @MaxLength(254, msg('maxLength'))
  email: string;

  /** Policy is NOT checked at login (only at creation) — just bound the length. */
  @ApiProperty({ format: 'password' })
  @IsString(msg('isString'))
  @IsNotEmpty(msg('isNotEmpty'))
  @MaxLength(PASSWORD_MAX_LENGTH, msg('maxLength'))
  password: string;
}
