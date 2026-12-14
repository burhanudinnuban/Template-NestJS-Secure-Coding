import type { LoggerService } from '@nestjs/common';
import { z } from 'zod';
import { CircuitOpenError, HttpClientError, type HttpClientOptions } from './http-client.types.js';
import { ResilientHttpClient } from './resilient-http.client.js';

const silentLogger: LoggerService = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };

const jsonResponse = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

function createClient(fetchFn: typeof fetch, overrides: Partial<HttpClientOptions> = {}) {
  return new ResilientHttpClient(
    {
      name: 'test-service',
      baseUrl: 'https://api.example.com/v1',
      retries: 2,
      retryBaseDelayMs: 1,
      circuitBreaker: { failureThreshold: 2, resetTimeoutMs: 60_000 },
      ...overrides,
    },
    silentLogger,
    fetchFn,
  );
}

describe('ResilientHttpClient', () => {
  it('returns parsed JSON data on success', async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(200, { ok: true }));
    const client = createClient(fetchFn);

    const response = await client.get<{ ok: boolean }>('/status', { query: { page: 1 } });

    expect(response.data).toEqual({ ok: true });
    const calledUrl = fetchFn.mock.calls[0][0] as URL;
    expect(calledUrl.toString()).toBe('https://api.example.com/v1/status?page=1');
  });

  it('validates the response against a schema (third-party data is untrusted)', async () => {
    const schema = z.object({ id: z.string(), amount: z.number() });
    const valid = createClient(
      vi.fn().mockResolvedValue(jsonResponse(200, { id: 'a', amount: 1 })),
    );
    await expect(valid.get('/x', { schema })).resolves.toMatchObject({
      data: { id: 'a', amount: 1 },
    });

    const invalid = createClient(
      vi.fn().mockResolvedValue(jsonResponse(200, { id: 1, amount: 'free', extra: '<script>' })),
    );
    await expect(invalid.get('/x', { schema })).rejects.toThrow(/unexpected response shape/);
  });

  it('rejects responses larger than maxResponseBytes', async () => {
    const big = jsonResponse(200, { data: 'x'.repeat(2_000) });
    const client = createClient(vi.fn().mockResolvedValue(big), { maxResponseBytes: 1_000 });

    await expect(client.get('/big')).rejects.toThrow(/exceeds 1000 bytes/);
  });

  it('retries idempotent requests on 503 and then succeeds', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(503, {}))
      .mockResolvedValueOnce(jsonResponse(200, { ok: true }));
    const client = createClient(fetchFn);

    await expect(client.get('/status')).resolves.toMatchObject({ status: 200 });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('does not retry when Retry-After asks to wait longer than allowed', async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(429, {}, { 'retry-after': '3600' }));
    const client = createClient(fetchFn, { maxRetryAfterMs: 1_000 });

    await expect(client.get('/limited')).rejects.toMatchObject({ status: 429 });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('does NOT retry a POST without idempotency key', async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse(503, {}));
    const client = createClient(fetchFn);

    await expect(client.post('/orders', { body: { a: 1 } })).rejects.toBeInstanceOf(
      HttpClientError,
    );
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('rejects absolute URLs and path traversal (SSRF protection)', async () => {
    const fetchFn = vi.fn();
    const client = createClient(fetchFn);

    await expect(client.get('http://169.254.169.254/latest/meta-data')).rejects.toThrow(
      /absolute URLs/,
    );
    await expect(client.get('//evil.example.com/x')).rejects.toThrow(/absolute URLs/);
    await expect(client.get('/\\evil.example.com/x')).rejects.toThrow(/absolute URLs/);
    await expect(client.get('../../admin')).rejects.toThrow(/escapes the base URL/);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('opens the circuit after consecutive failures, fails fast and reports it', async () => {
    const fetchFn = vi.fn().mockImplementation(() => Promise.resolve(jsonResponse(500, {})));
    const client = createClient(fetchFn, { retries: 0 });

    await expect(client.get('/a')).rejects.toBeInstanceOf(HttpClientError);
    await expect(client.get('/a')).rejects.toBeInstanceOf(HttpClientError);
    await expect(client.get('/a')).rejects.toBeInstanceOf(CircuitOpenError);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(client.status()).toMatchObject({
      name: 'test-service',
      host: 'api.example.com',
      circuit: 'OPEN',
      consecutiveFailures: 2,
    });
  });

  it('does not open the circuit for client errors (4xx)', async () => {
    const fetchFn = vi.fn().mockImplementation(() => Promise.resolve(jsonResponse(404, {})));
    const client = createClient(fetchFn, { retries: 0 });

    for (let i = 0; i < 3; i += 1) {
      await expect(client.get('/missing')).rejects.toMatchObject({ status: 404 });
    }
    expect(client.status().circuit).toBe('CLOSED');
  });
});

describe('ResilientHttpClient — hardening', () => {
  it('rejects dot segments, also when encoded (id ".." must not reach another endpoint)', async () => {
    const fetchFn = vi.fn();
    const client = createClient(fetchFn);

    await expect(client.get('records/..')).rejects.toThrow(/escapes the base URL/);
    await expect(client.get('records/%2e%2e/admin')).rejects.toThrow(/escapes the base URL/);
    await expect(client.get('records/./x')).rejects.toThrow(/escapes the base URL/);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('never serializes the third-party response body (keeps it out of logs)', async () => {
    const client = createClient(
      vi.fn().mockResolvedValue(jsonResponse(400, { token: 'vendor-secret', name: 'Budi' })),
    );

    const error = (await client.post('/x').catch((e: unknown) => e)) as HttpClientError;

    expect(error.responseBody).toEqual({ token: 'vendor-secret', name: 'Budi' });
    expect(JSON.stringify(error)).not.toContain('vendor-secret');
    expect(Object.keys(error)).not.toContain('responseBody');
  });
});
