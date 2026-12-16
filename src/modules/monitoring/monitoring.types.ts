/** What the request tracker hands to the analytics recorder and the warning detector. */
export interface ApiRequestRecord {
  at: Date;
  method: string;
  /** Route template (`/api/v1/users/:id`) or `(unmatched)`. */
  route: string;
  statusCode: number;
  durationMs: number;
  userId: string | null;
  ip: string | null;
  requestId: string | null;
  /** Stable error code set by the exception filter, e.g. `IP_NOT_ALLOWED`. */
  errorCode: string | null;
}

/** Route of a request that matched no endpoint: the raw URL is never stored. */
export const UNMATCHED_ROUTE = '(unmatched)';
