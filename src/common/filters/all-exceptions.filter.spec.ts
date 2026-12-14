import { type ArgumentsHost, HttpStatus, Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { HttpAdapterHost } from '@nestjs/core';
import type { I18nService } from 'nestjs-i18n';
import { QueryFailedError } from 'typeorm';
import type { AppConfig } from '../../config/configuration.js';
import { HttpClientError } from '../../infrastructure/http-client/http-client.types.js';
import type { ApiErrorResponse } from '../interfaces/api-response.interface.js';
import { AppException } from '../exceptions/app.exception.js';
import { AllExceptionsFilter } from './all-exceptions.filter.js';

function setup({ isDevelopment = false } = {}) {
  vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  const reply = vi.fn();
  const adapterHost = { httpAdapter: { reply } } as unknown as HttpAdapterHost;
  const i18n = { translate: vi.fn((key: string) => `t:${key}`) } as unknown as I18nService;
  const config = {
    get: (key: string) => (key === 'app' ? { isDevelopment } : 'id'),
  } as unknown as ConfigService<AppConfig, true>;

  const request = {
    id: 'req-12345678',
    url: '/api/v1/x?token=secret',
    originalUrl: '/api/v1/x?token=secret',
  };
  const host = {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({}) }),
  } as unknown as ArgumentsHost;

  const filter = new AllExceptionsFilter(adapterHost, i18n, config);
  const run = (exception: unknown) => {
    filter.catch(exception, host);
    const [, body, status] = reply.mock.lastCall as [unknown, ApiErrorResponse, number];
    return { body, status };
  };
  return { run };
}

describe('AllExceptionsFilter', () => {
  it('returns the code and translated message of business errors', () => {
    const { run } = setup();
    const { body, status } = run(
      new AppException({
        code: 'USER_NOT_FOUND',
        status: HttpStatus.NOT_FOUND,
        messageKey: 'users.errors.notFound',
      }),
    );

    expect(status).toBe(404);
    expect(body.error).toEqual({ code: 'USER_NOT_FOUND', message: 't:users.errors.notFound' });
    expect(body.path).toBe('/api/v1/x'); // query string (may hold secrets) is never echoed
    expect(body.requestId).toBe('req-12345678');
  });

  it('maps third-party failures to 503 without revealing the vendor or its response', () => {
    const { run } = setup();
    const { body, status } = run(
      new HttpClientError('sap-erp responded with HTTP 500', 500, { internal: 'db password' }),
    );

    expect(status).toBe(503);
    expect(body.error.code).toBe('INTEGRATION_UNAVAILABLE');
    expect(JSON.stringify(body)).not.toMatch(/sap-erp|db password/);
  });

  it('hides internal errors and stack traces outside development', () => {
    const { run } = setup({ isDevelopment: false });
    const { body, status } = run(new Error('connect ECONNREFUSED 10.0.0.5:5432'));

    expect(status).toBe(500);
    expect(body.error.code).toBe('INTERNAL_ERROR');
    expect(body.debug).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain('10.0.0.5');
  });

  it('turns unique-constraint violations into 409 without SQL details', () => {
    const { run } = setup();
    const error = new QueryFailedError(
      'INSERT INTO users ...',
      [],
      Object.assign(new Error('dup'), { code: '23505' }),
    );
    const { body, status } = run(error);

    expect(status).toBe(409);
    expect(JSON.stringify(body)).not.toContain('INSERT');
  });
});
