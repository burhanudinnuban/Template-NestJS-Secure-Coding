import { OmitType, PartialType } from '@nestjs/swagger';
import { CreateMenuDto } from './create-menu.dto.js';

/** `code` and `area` identify a menu and cannot be changed. */
export class UpdateMenuDto extends PartialType(OmitType(CreateMenuDto, ['code', 'area'] as const), {
  skipNullProperties: false,
}) {}
