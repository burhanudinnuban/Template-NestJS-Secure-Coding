import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, IsStrongPassword, MaxLength } from 'class-validator';
import { msg } from '../../../common/validation/validation-message.js';
import { PASSWORD_MAX_LENGTH, PASSWORD_POLICY } from '../../users/users.constants.js';

export class ChangePasswordDto {
  @ApiProperty({ format: 'password' })
  @IsString(msg('isString'))
  @IsNotEmpty(msg('isNotEmpty'))
  @MaxLength(PASSWORD_MAX_LENGTH, msg('maxLength'))
  currentPassword: string;

  @ApiProperty({
    format: 'password',
    description: 'Min. 12 characters with upper case, lower case, number and symbol',
  })
  @IsString(msg('isString'))
  @MaxLength(PASSWORD_MAX_LENGTH, msg('maxLength'))
  @IsStrongPassword(PASSWORD_POLICY, msg('isStrongPassword'))
  newPassword: string;
}
