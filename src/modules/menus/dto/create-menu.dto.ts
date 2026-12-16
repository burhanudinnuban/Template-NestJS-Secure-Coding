import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { IsOptionalNotNull } from '../../../common/validation/optional.js';
import { trim, trimLowercase } from '../../../common/validation/transformers.js';
import { msg } from '../../../common/validation/validation-message.js';
import { ROLE_CODE_PATTERN } from '../../access-control/dto/create-role.dto.js';
import { ALL_PERMISSIONS, type Permission } from '../../access-control/permission-catalog.js';
import { IsMenuPath } from '../menu-path.js';
import { MENU_AREAS, MENU_ICONS, MENU_PATH_MAX_LENGTH, type MenuArea } from '../menu.constants.js';
import { MenuLabelsDto } from './menu-labels.dto.js';

export class CreateMenuDto {
  @ApiProperty({ example: 'work-orders', maxLength: 50, description: 'Cannot be changed later.' })
  @Transform(trimLowercase)
  @IsString(msg('isString'))
  @MaxLength(50, msg('maxLength'))
  @Matches(ROLE_CODE_PATTERN, msg('matches'))
  code: string;

  @ApiProperty({ enum: MENU_AREAS, description: 'Cannot be changed later.' })
  @IsIn(MENU_AREAS, msg('isIn'))
  area: MenuArea;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID('all', msg('isUUID'))
  parentId?: string | null;

  @ApiProperty({ type: MenuLabelsDto })
  @IsObject(msg('isObject'))
  @ValidateNested()
  @Type(() => MenuLabelsDto)
  labels: MenuLabelsDto;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '/work-orders',
    description: 'Internal path or https:// URL. Null = group header.',
  })
  @IsOptional()
  @Transform(trim)
  @IsString(msg('isString'))
  @MaxLength(MENU_PATH_MAX_LENGTH, msg('maxLength'))
  @IsMenuPath(msg('matches'))
  path?: string | null;

  @ApiPropertyOptional({ type: String, enum: MENU_ICONS, nullable: true })
  @IsOptional()
  @IsIn(MENU_ICONS, msg('isIn'))
  icon?: string | null;

  @ApiPropertyOptional({ minimum: 0, maximum: 9999, default: 0 })
  @IsOptionalNotNull()
  @IsInt(msg('isInt'))
  @Min(0, msg('min'))
  @Max(9999, msg('max'))
  sortOrder?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptionalNotNull()
  @IsBoolean(msg('isBoolean'))
  isActive?: boolean;

  @ApiPropertyOptional({
    default: false,
    description: 'Dashboard menus: visible to every signed-in user (else only to roleIds).',
  })
  @IsOptionalNotNull()
  @IsBoolean(msg('isBoolean'))
  visibleToAll?: boolean;

  @ApiPropertyOptional({
    type: String,
    enum: ALL_PERMISSIONS,
    nullable: true,
    description: 'Dashboard menus: also hidden from users without this permission.',
  })
  @IsOptional()
  @IsIn(ALL_PERMISSIONS, msg('isIn'))
  requiredPermission?: Permission | null;

  @ApiPropertyOptional({ type: [String], format: 'uuid', description: 'Roles that see the menu' })
  @IsOptionalNotNull()
  @IsArray(msg('isArray'))
  @ArrayMaxSize(50, msg('arrayMaxSize'))
  @ArrayUnique(msg('arrayUnique'))
  @IsUUID('all', msg('isUUID', { each: true }))
  roleIds?: string[];
}
