import type { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../../config/configuration.js';
import { HttpClientFactory } from './http-client.factory.js';

function createFactory({ isProduction = false, allowedHosts = [] as string[] } = {}) {
  const values: Record<string, unknown> = {
    app: { isProduction },
    'outbound.allowedHosts': allowedHosts,
    'outbound.maxResponseBytes': 1024,
  };
  const config = { get: (key: string) => values[key] };
  return new HttpClientFactory(config as unknown as ConfigService<AppConfig, true>);
}

describe('HttpClientFactory (outbound security policy)', () => {
  it('creates a client and lists its status', () => {
    const factory = createFactory();
    factory.create({ name: 'erp', baseUrl: 'http://erp.local' });

    expect(factory.listStatus()).toEqual([
      expect.objectContaining({ name: 'erp', host: 'erp.local', circuit: 'CLOSED' }),
    ]);
  });

  it('requires HTTPS and a non-empty allow-list in production', () => {
    expect(() =>
      createFactory({ isProduction: true, allowedHosts: ['erp.example.com'] }).create({
        name: 'erp',
        baseUrl: 'http://erp.example.com',
      }),
    ).toThrow(/HTTPS/);
    expect(() =>
      createFactory({ isProduction: true }).create({
        name: 'erp',
        baseUrl: 'https://erp.example.com',
      }),
    ).toThrow(/OUTBOUND_ALLOWED_HOSTS must be set/);
  });

  it('rejects hosts outside the allow-list', () => {
    const factory = createFactory({ allowedHosts: ['erp.example.com'] });
    expect(() => factory.create({ name: 'evil-api', baseUrl: 'https://evil.example.com' })).toThrow(
      /not in OUTBOUND_ALLOWED_HOSTS/,
    );
  });

  it('rejects credentials in the URL, invalid and duplicate names', () => {
    const factory = createFactory();
    expect(() => factory.create({ name: 'erp', baseUrl: 'https://user:pass@erp.local' })).toThrow(
      /credentials/,
    );
    expect(() => factory.create({ name: 'Bad Name', baseUrl: 'https://erp.local' })).toThrow(
      /Invalid HTTP client name/,
    );
    factory.create({ name: 'erp', baseUrl: 'https://erp.local' });
    expect(() => factory.create({ name: 'erp', baseUrl: 'https://erp.local' })).toThrow(
      /already exists/,
    );
  });
});
