/**
 * API versions — URI versioning: `/api/v1/...`, `/api/v2/...`.
 *
 * A new version is needed ONLY for a breaking change of an endpoint (removed/renamed field,
 * changed type or meaning, new required input, different status code). Additive changes stay
 * in the current version. Full rules: docs/API-VERSIONING.md.
 *
 * To introduce v2 of an endpoint:
 *   1. add `V2: '2'` below;
 *   2. add the new handler with `@Version(ApiVersion.V2)` (v1 keeps working unchanged);
 *   3. mark the v1 handler `@Deprecated({ since, sunset, successor })`;
 *   4. run `npm run api:contract:update` and commit `api-contract/openapi.json`.
 */
export const ApiVersion = {
  V1: '1',
} as const;

export type ApiVersion = (typeof ApiVersion)[keyof typeof ApiVersion];

/** Used for controllers that do not declare a version. */
export const DEFAULT_API_VERSION: ApiVersion = ApiVersion.V1;
