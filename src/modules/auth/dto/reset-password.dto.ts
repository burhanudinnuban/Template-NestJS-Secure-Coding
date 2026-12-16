import { ApiProperty, PickType } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';
import { msg } from '../../../common/validation/validation-message.js';
import { ChangePasswordDto } from './change-password.dto.js';

export class ResetPasswordDto extends PickType(ChangePasswordDto, ['newPassword'] as const) {
  @ApiProperty({ description: 'One-time token from the reset link' })
  @IsString(msg('isString'))
  @MaxLength(100, msg('maxLength'))
  token: string;
}
