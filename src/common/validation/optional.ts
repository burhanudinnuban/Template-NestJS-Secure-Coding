import { ValidateIf } from 'class-validator';

/**
 * Like `@IsOptional()`, but only `undefined` (field not sent) skips validation: `null` is
 * validated — and rejected — by the other decorators. Use it for optional fields whose
 * database column is NOT NULL, so `{ "isActive": null }` gives 400 instead of a 500.
 *
 * For update DTOs built with `PartialType`, pass `{ skipNullProperties: false }` for the
 * same behaviour on every inherited field.
 */
export const IsOptionalNotNull = () =>
  ValidateIf((_object: object, value: unknown) => value !== undefined);
