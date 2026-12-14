import type { z } from 'zod';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface CircuitBreakerOptions {
  /** Consecutive failures before the circuit opens. */
  failureThreshold: number;
  /** How long the circuit stays open before a trial request is allowed. */
  resetTimeoutMs: number;
}

export interface HttpClientOptions {
  /** Short, unique name of the third party, used in logs, errors and status (e.g. `sap-erp`). */
  name: string;
  /** Base URL. Requests can only target paths under this URL (SSRF protection). */
  baseUrl: string;
  /** Per-attempt timeout. Default: 10s. */
  timeoutMs?: number;
  /** Retries for idempotent requests (GET/PUT/DELETE or with idempotency key). Default: 2. */
  retries?: number;
  /** Base delay for exponential backoff. Default: 300ms. */
  retryBaseDelayMs?: number;
  /** Longest `Retry-After` the client is willing to wait before retrying. Default: 10s. */
  maxRetryAfterMs?: number;
  /** Maximum response body size. Default: OUTBOUND_MAX_RESPONSE_BYTES (5 MiB). */
  maxResponseBytes?: number;
  /** Headers sent with every request (e.g. API key). Values are never logged. */
  defaultHeaders?: Record<string, string>;
  /** Default: { failureThreshold: 5, resetTimeoutMs: 30s }. `false` disables it. */
  circuitBreaker?: CircuitBreakerOptions | false;
}

export interface HttpRequestOptions<T = unknown> {
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs?: number;
  /** Makes a POST/PATCH safe to retry. Sent as the `Idempotency-Key` header. */
  idempotencyKey?: string;
  /**
   * Zod schema the response body MUST match. Strongly recommended: data from a third
   * party is untrusted input. On mismatch an `HttpClientError` is thrown.
   */
  schema?: z.ZodType<T>;
}

export interface HttpResponse<T> {
  status: number;
  headers: Headers;
  data: T;
}

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

/** Snapshot of one outbound client, shown on `GET /api/v1/integrations/status`. */
export interface HttpClientStatus {
  name: string;
  host: string;
  circuit: CircuitState | 'DISABLED';
  consecutiveFailures: number;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  /** Short reason of the last failure (no response body, no secrets). */
  lastError: string | null;
}

export class HttpClientError extends Error {
  /**
   * Parsed body of the failed response, for adapters that need the vendor's error code.
   * Non-enumerable on purpose: loggers and JSON serializers skip it, so third-party
   * payloads (personal data, tokens) never end up in the logs.
   */
  declare readonly responseBody?: unknown;

  constructor(
    message: string,
    readonly status?: number,
    responseBody?: unknown,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'HttpClientError';
    Object.defineProperty(this, 'responseBody', { value: responseBody, enumerable: false });
  }
}

export class CircuitOpenError extends HttpClientError {
  constructor(clientName: string) {
    super(`Circuit for "${clientName}" is open — request rejected without calling the service`);
    this.name = 'CircuitOpenError';
  }
}
