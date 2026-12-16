import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { trim } from '../../../common/validation/transformers.js';
import { msg } from '../../../common/validation/validation-message.js';
import { MENU_LABEL_MAX_LENGTH } from '../menu.constants.js';

/** One label per supported language (`id` = Bahasa Indonesia, `en` = English). */
export class MenuLabelsDto {
  @ApiProperty({ example: 'Pengguna', maxLength: MENU_LABEL_MAX_LENGTH })
  @Transform(trim)
  @IsString(msg('isString'))
  @IsNotEmpty(msg('isNotEmpty'))
  @MaxLength(MENU_LABEL_MAX_LENGTH, msg('maxLength'))
  id: string;

  @ApiProperty({ example: 'Users', maxLength: MENU_LABEL_MAX_LENGTH })
  @Transform(trim)
  @IsString(msg('isString'))
  @IsNotEmpty(msg('isNotEmpty'))
  @MaxLength(MENU_LABEL_MAX_LENGTH, msg('maxLength'))
  en: string;
}
