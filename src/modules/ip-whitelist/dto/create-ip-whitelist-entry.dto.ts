import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateBy,
  type ValidationOptions,
} from 'class-validator';
import { isIpNetwork, MAX_NETWORK_LENGTH } from '../../../common/security/ip-address.util.js';
import { IsOptionalNotNull } from '../../../common/validation/optional.js';
import { trim } from '../../../common/validation/transformers.js';
import { msg } from '../../../common/validation/validation-message.js';

/** IPv4/IPv6 address or CIDR network accepted by the allow-list (see ip-address.util.ts). */
const IsIpNetwork = (options?: ValidationOptions) =>
  ValidateBy({ name: 'isIpNetwork', validator: { validate: isIpNetwork } }, options);

export const IP_WHITELIST_LABEL_MAX_LENGTH = 100;
export const IP_WHITELIST_DESCRIPTION_MAX_LENGTH = 255;

export class CreateIpWhitelistEntryDto {
  @ApiProperty({
    example: '203.0.113.0/24',
    maxLength: MAX_NETWORK_LENGTH,
    description:
      'IPv4/IPv6 address or CIDR network. Host bits must be zero; broadest /8 (IPv4), /32 (IPv6).',
  })
  @Transform(trim)
  @IsString(msg('isString'))
  @MaxLength(MAX_NETWORK_LENGTH, msg('maxLength'))
  @IsIpNetwork(msg('isIpNetwork'))
  cidr: string;

  @ApiProperty({ example: 'Kantor pusat', maxLength: IP_WHITELIST_LABEL_MAX_LENGTH })
  @Transform(trim)
  @IsString(msg('isString'))
  @IsNotEmpty(msg('isNotEmpty'))
  @MaxLength(IP_WHITELIST_LABEL_MAX_LENGTH, msg('maxLength'))
  label: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: IP_WHITELIST_DESCRIPTION_MAX_LENGTH,
  })
  @IsOptional()
  @Transform(trim)
  @IsString(msg('isString'))
  @MaxLength(IP_WHITELIST_DESCRIPTION_MAX_LENGTH, msg('maxLength'))
  description?: string | null;

  @ApiPropertyOptional({ default: true })
  @IsOptionalNotNull()
  @IsBoolean(msg('isBoolean'))
  isActive?: boolean;

  @ApiPropertyOptional({
    type: String,
    format: 'date-time',
    nullable: true,
    description:
      'Temporary access: stops working at this time (must be in the future). Null = no expiry.',
  })
  @IsOptional()
  @IsISO8601({ strict: true, strictSeparator: true }, msg('isISO8601'))
  expiresAt?: string | null;
}
