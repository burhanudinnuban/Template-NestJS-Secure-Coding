import type { TransformFnParams } from 'class-transformer';

/** Trims string input. Use with `@Transform(trim)`. */
export const trim = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** Trims + lower-cases string input (e-mail addresses). Use with `@Transform(trimLowercase)`. */
export const trimLowercase = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

/** Converts the query-string values "true"/"false" to booleans. */
export const toBoolean = ({ value }: TransformFnParams): unknown => {
  if (value === 'true' || value === true) {
    return true;
  }
  if (value === 'false' || value === false) {
    return false;
  }
  return value;
};
