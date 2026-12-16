import { OmitType, PartialType } from '@nestjs/swagger';
import { CreateRoleDto } from './create-role.dto.js';

/** The code is the stable identifier of a role: it can never be changed. */
export class UpdateRoleDto extends PartialType(OmitType(CreateRoleDto, ['code'] as const), {
  skipNullProperties: false,
}) {}
