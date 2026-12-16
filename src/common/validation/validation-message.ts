import { i18nValidationMessage } from 'nestjs-i18n';
import type { ValidationOptions } from 'class-validator';

/**
 * Keys available in `src/i18n/<lang>/validation.json`.
 * Add a key here AND in every language file when you need a new message.
 */
export type ValidationMessageKey =
  | 'isNotEmpty'
  | 'isString'
  | 'isEmail'
  | 'isEnum'
  | 'isBoolean'
  | 'isInt'
  | 'isUUID'
  | 'isIn'
  | 'min'
  | 'max'
  | 'minLength'
  | 'maxLength'
  | 'matches'
  | 'isStrongPassword'
  | 'isArray'
  | 'arrayUnique'
  | 'arrayMinSize'
  | 'arrayMaxSize'
  | 'isObject'
  | 'isIpNetwork'
  | 'isIP'
  | 'isTimeZone'
  | 'isISO8601'
  | 'whitelistValidation';

/**
 * Returns class-validator options with a translatable message.
 *
 * @example
 *   @IsEmail({}, msg('isEmail'))
 *   @MaxLength(254, msg('maxLength'))
 *   email: string;
 */
export function msg(
  key: ValidationMessageKey,
  options: Omit<ValidationOptions, 'message'> = {},
): ValidationOptions {
  return { ...options, message: i18nValidationMessage(`validation.${key}`) };
}
