import { setTimeout as sleep } from 'node:timers/promises';
import type { LoggerService } from '@nestjs/common';
import { CircuitBreaker } from './circuit-breaker.js';
import {
  CircuitOpenError,
  HttpClientError,
  type HttpClientOptions,
  type HttpClientStatus,
  type HttpMethod,
  type HttpRequestOptions,
  type HttpResponse,
} from './http-client.types.js';

const IDEMPOTENT_METHODS = new Set<HttpMethod>(['GET', 'PUT', 'DELETE']);
const RETRYABLE_STATUSES = new Set([408, 429, 502, 503, 504]);
const DEFAULTS = {
  timeoutMs: 10_000,
  retries: 2,
  retryBaseDelayMs: 300,
  maxRetryAfterMs: 10_000,
  maxResponseBytes: 5 * 1024 * 1024,
  circuitBreaker: { failureThreshold: 5, resetTimeoutMs: 30_000 },
};

/**
 * HTTP client for calling third-party services. Reliability and security built in:
 *  - timeout per attempt (no hanging requests)
 *  - retry with exponential backoff + jitter, honouring `Retry-After` (idempotent requests only)
 *  - circuit breaker (fail fast while the remote service is down)
 *  - response schema validation (`schema` option) — third-party data is untrusted input
 *  - response size limit (memory protection)
 *  - SSRF protection: only relative paths under `baseUrl`, redirects are refused
 *
 * Create instances through `HttpClientFactory`, which also enforces the outbound host
 * allow-list (OUTBOUND_ALLOWED_HOSTS) and HTTPS in production.
 */
export class ResilientHttpClient {
  private readonly baseUrl: URL;
  private readonly breaker?: CircuitBreaker;
  private lastSuccessAt: Date | null = null;
  private lastFailureAt: Date | null = null;
  private lastError: string | null = null;

  constructor(
    private readonly options: HttpClientOptions,
    private readonly logger: LoggerService,
    private readonly fetchFn: typeof fetch = fetch,
  ) {
    // Trailing slash so `new URL('path', base)` appends instead of replacing the last segment.
    this.baseUrl = new URL(options.baseUrl.endsWith('/') ? options.baseUrl : `${options.baseUrl}/`);
    const breakerOptions = options.circuitBreaker ?? DEFAULTS.circuitBreaker;
    if (breakerOptions !== false) {
      this.breaker = new CircuitBreaker(breakerOptions);
    }
  }

  get name(): string {
    return this.options.name;
  }

  get<T = unknown>(path: string, options?: HttpRequestOptions<T>) {
    return this.request<T>('GET', path, options);
  }

  post<T = unknown>(path: string, options?: HttpRequestOptions<T>) {
    return this.request<T>('POST', path, options);
  }

  put<T = unknown>(path: string, options?: HttpRequestOptions<T>) {
    return this.request<T>('PUT', path, options);
  }

  patch<T = unknown>(path: string, options?: HttpRequestOptions<T>) {
    return this.request<T>('PATCH', path, options);
  }

  delete<T = unknown>(path: string, options?: HttpRequestOptions<T>) {
    return this.request<T>('DELETE', path, options);
  }

  status(): HttpClientStatus {
    return {
      name: this.options.name,
      host: this.baseUrl.host,
      circuit: this.breaker?.currentState ?? 'DISABLED',
      consecutiveFailures: this.breaker?.consecutiveFailures ?? 0,
      lastSuccessAt: this.lastSuccessAt?.toISOString() ?? null,
      lastFailureAt: this.lastFailureAt?.toISOString() ?? null,
      lastError: this.lastError,
    };
  }

  async request<T = unknown>(
    method: HttpMethod,
    path: string,
    options: HttpRequestOptions<T> = {},
  ): Promise<HttpResponse<T>> {
    if (this.breaker && !this.breaker.canRequest()) {
      throw new CircuitOpenError(this.options.name);
    }

    const url = this.buildUrl(path, options.query);
    const canRetry = IDEMPOTENT_METHODS.has(method) || Boolean(options.idempotencyKey);
    const maxAttempts = canRetry ? (this.options.retries ?? DEFAULTS.retries) + 1 : 1;

    let attempt = 0;
    while (true) {
      attempt += 1;
      const startedAt = Date.now();
      try {
        const response = await this.fetchFn(url, {
          method,
          headers: this.buildHeaders(options),
          body: options.body === undefined ? undefined : JSON.stringify(options.body),
          signal: AbortSignal.timeout(
            options.timeoutMs ?? this.options.timeoutMs ?? DEFAULTS.timeoutMs,
          ),
          redirect: 'error',
        });

        this.logger.log(
          `${this.options.name} ${method} ${url.pathname} -> ${response.status} (${Date.now() - startedAt}ms)`,
        );

        if (RETRYABLE_STATUSES.has(response.status) && attempt < maxAttempts) {
          const delay = this.retryDelay(attempt, response.headers.get('retry-after'));
          if (delay !== null) {
            await response.body?.cancel();
            await sleep(delay);
            continue;
          }
        }

        const data = await this.readBody(response);
        if (!response.ok) {
          throw new HttpClientError(
            `${this.options.name} responded with HTTP ${response.status}`,
            response.status,
            data,
          );
        }

        const parsed = this.validate(data, options);
        this.markSuccess();
        return { status: response.status, headers: response.headers, data: parsed };
      } catch (error) {
        if (error instanceof HttpClientError) {
          // 5xx / invalid responses count against the circuit; 4xx are caller errors.
          if (error.status === undefined || error.status >= 500) {
            this.markFailure(error.message);
          }
          throw error;
        }
        // Network error or timeout.
        if (attempt < maxAttempts) {
          await sleep(this.backoffDelay(attempt));
          continue;
        }
        const reason = error instanceof Error ? error.message : 'unknown error';
        this.markFailure(reason);
        throw new HttpClientError(
          `${this.options.name} request failed: ${reason}`,
          undefined,
          undefined,
          { cause: error },
        );
      }
    }
  }

  private validate<T>(data: unknown, options: HttpRequestOptions<T>): T {
    if (!options.schema) {
      return data as T;
    }
    const result = options.schema.safeParse(data);
    if (!result.success) {
      // Never include the response body in the message: it may contain personal data.
      throw new HttpClientError(
        `${this.options.name} returned an unexpected response shape (${result.error.issues.length} issue(s))`,
      );
    }
    return result.data;
  }

  /** Reads the body with a hard size limit, then parses JSON when declared as JSON. */
  private async readBody(response: Response): Promise<unknown> {
    const limit = this.options.maxResponseBytes ?? DEFAULTS.maxResponseBytes;
    const declaredLength = Number(response.headers.get('content-length') ?? 0);
    if (declaredLength > limit) {
      await response.body?.cancel();
      throw this.tooLarge(limit);
    }

    const chunks: Uint8Array[] = [];
    let received = 0;
    if (response.body) {
      const reader = response.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        received += value.byteLength;
        if (received > limit) {
          await reader.cancel();
          throw this.tooLarge(limit);
        }
        chunks.push(value);
      }
    }

    const text = Buffer.concat(chunks).toString('utf8');
    if (!text) {
      return null;
    }
    if ((response.headers.get('content-type') ?? '').includes('json')) {
      try {
        return JSON.parse(text) as unknown;
      } catch {
        throw new HttpClientError(`${this.options.name} returned invalid JSON`, response.status);
      }
    }
    return text;
  }

  private tooLarge(limit: number): HttpClientError {
    return new HttpClientError(`${this.options.name} response exceeds ${limit} bytes`);
  }

  /** Delay before the next retry, or `null` when the server asks us to wait too long. */
  private retryDelay(attempt: number, retryAfter: string | null): number | null {
    if (!retryAfter) {
      return this.backoffDelay(attempt);
    }
    const seconds = Number(retryAfter);
    const waitMs = Number.isFinite(seconds)
      ? seconds * 1000
      : Math.max(0, new Date(retryAfter).getTime() - Date.now());
    if (Number.isNaN(waitMs)) {
      return this.backoffDelay(attempt);
    }
    return waitMs <= (this.options.maxRetryAfterMs ?? DEFAULTS.maxRetryAfterMs) ? waitMs : null;
  }

  private backoffDelay(attempt: number): number {
    const base = this.options.retryBaseDelayMs ?? DEFAULTS.retryBaseDelayMs;
    return base * 2 ** (attempt - 1) + Math.random() * base;
  }

  private markSuccess(): void {
    this.breaker?.recordSuccess();
    this.lastSuccessAt = new Date();
  }

  private markFailure(reason: string): void {
    this.breaker?.recordFailure();
    this.lastFailureAt = new Date();
    this.lastError = reason.slice(0, 200);
  }

  private buildUrl(path: string, query: HttpRequestOptions['query']): URL {
    // Absolute or protocol-relative URLs would let a caller reach any host (SSRF).
    if (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith('//') || path.includes('\\')) {
      throw new HttpClientError(`${this.options.name}: absolute URLs are not allowed`);
    }
    // Dot segments (also encoded: %2e) would let an id like ".." reach another endpoint.
    if (hasDotSegment(path)) {
      throw new HttpClientError(`${this.options.name}: path escapes the base URL`);
    }
    const url = new URL(path.replace(/^\/+/, ''), this.baseUrl);
    if (url.origin !== this.baseUrl.origin || !url.pathname.startsWith(this.baseUrl.pathname)) {
      throw new HttpClientError(`${this.options.name}: path escapes the base URL`);
    }
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) {
        url.searchParams.set(key, String(value));
      }
    }
    return url;
  }

  private buildHeaders(options: HttpRequestOptions<unknown>): Record<string, string> {
    return {
      accept: 'application/json',
      ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
      ...this.options.defaultHeaders,
      ...options.headers,
      ...(options.idempotencyKey ? { 'idempotency-key': options.idempotencyKey } : {}),
    };
  }
}

function hasDotSegment(path: string): boolean {
  const pathname = path.split(/[?#]/)[0] ?? '';
  return pathname.split('/').some((segment) => {
    let decoded: string;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      return true; // malformed encoding: refuse rather than guess
    }
    return decoded === '.' || decoded === '..';
  });
}
