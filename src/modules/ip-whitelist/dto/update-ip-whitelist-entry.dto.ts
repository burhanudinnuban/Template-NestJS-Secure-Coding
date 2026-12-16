import { PartialType } from '@nestjs/swagger';
import { CreateIpWhitelistEntryDto } from './create-ip-whitelist-entry.dto.js';

/** Every field is optional; `null` is only accepted where the column is nullable. */
export class UpdateIpWhitelistEntryDto extends PartialType(CreateIpWhitelistEntryDto, {
  skipNullProperties: false,
}) {}
