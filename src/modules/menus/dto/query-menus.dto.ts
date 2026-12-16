import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { msg } from '../../../common/validation/validation-message.js';
import { MENU_AREAS, type MenuArea } from '../menu.constants.js';

export class QueryMenusDto {
  @ApiPropertyOptional({ enum: MENU_AREAS })
  @IsOptional()
  @IsIn(MENU_AREAS, msg('isIn'))
  area?: MenuArea;
}
