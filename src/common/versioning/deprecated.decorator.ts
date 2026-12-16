import { applyDecorators, SetMetadata } from '@nestjs/common';
import { ApiOperation } from '@nestjs/swagger';

export const DEPRECATION_KEY = 'api:deprecation';

export interface DeprecationPolicy {
  /** Day the endpoint was deprecated, `YYYY-MM-DD` (UTC). */
  since: string;
  /** Day after which it may be removed, `YYYY-MM-DD` (UTC). Announce it to API consumers. */
  sunset: string;
  /** Path of the replacement, e.g. `/api/v2/users/{id}`. */
  successor?: string;
}

/** Header values, computed once at startup. */
export interface ResolvedDeprecation {
  /** RFC 9745 structured date, e.g. `@1798761600`. */
  deprecation: string;
  /** RFC 8594 HTTP-date, e.g. `Fri, 01 Oct 2027 00:00:00 GMT`. */
  sunset: string;
  /** `</api/v2/users/{id}>; rel="successor-version"` */
  link: string | null;
}

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
/** Relative API path only: no scheme/host, no characters that could break the header. */
const SUCCESSOR_PATTERN = /^\/[A-Za-z0-9/_{}.:-]{1,200}$/;

function parseDay(value: string, field: string): Date {
  const date = new Date(`${value}T00:00:00Z`);
  if (
    !DAY_PATTERN.test(value) ||
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new Error(`@Deprecated(): "${field}" must be a valid YYYY-MM-DD date`);
  }
  return date;
}

/** Validates the policy (fails at startup, never at request time) and builds the header values. */
export function resolveDeprecation(policy: DeprecationPolicy): ResolvedDeprecation {
  const since = parseDay(policy.since, 'since');
  const sunset = parseDay(policy.sunset, 'sunset');
  if (sunset.getTime() <= since.getTime()) {
    throw new Error('@Deprecated(): "sunset" must be after "since"');
  }
  if (policy.successor !== undefined && !SUCCESSOR_PATTERN.test(policy.successor)) {
    throw new Error('@Deprecated(): "successor" must be a relative API path such as /api/v2/users');
  }
  return {
    deprecation: `@${Math.floor(since.getTime() / 1000)}`,
    sunset: sunset.toUTCString(),
    link: policy.successor ? `<${policy.successor}>; rel="successor-version"` : null,
  };
}

/**
 * Marks an endpoint as deprecated. It keeps working exactly as before, but every response
 * carries the standard headers, so API consumers (and their monitoring) are warned:
 *
 *   Deprecation: @1798761600                       (RFC 9745)
 *   Sunset: Fri, 01 Oct 2027 00:00:00 GMT          (RFC 8594)
 *   Link: </api/v2/users/{id}>; rel="successor-version"
 *
 * Calls are logged (rate-limited) so you can see when nobody uses the old version any more.
 * Nothing is switched off automatically on the sunset date — remove the handler in a later
 * release, once the logs show no traffic.
 *
 * @example
 *   @Deprecated({ since: '2027-01-15', sunset: '2027-07-15', successor: '/api/v2/users/{id}' })
 *   @Get(':id')
 *   findOneV1() {}
 */
export const Deprecated = (policy: DeprecationPolicy): MethodDecorator =>
  applyDecorators(
    SetMetadata(DEPRECATION_KEY, resolveDeprecation(policy)),
    // `summary: undefined` keeps a summary set by another @ApiOperation().
    ApiOperation({ deprecated: true, summary: undefined }),
  );
