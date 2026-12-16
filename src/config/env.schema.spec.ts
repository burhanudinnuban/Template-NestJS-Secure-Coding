import { buildConfiguration } from './configuration.js';
import { envSchema } from './env.schema.js';

/** Minimal valid environment (development). Values are test fixtures, not real secrets. */
const base = {
  NODE_ENV: 'development',
  DB_HOST: 'localhost',
  DB_USERNAME: 'app',
  DB_PASSWORD: 'db-password',
  DB_NAME: 'app',
  REDIS_HOST: 'localhost',
  STORAGE_ENDPOINT: 'http://localhost:9000',
  STORAGE_ACCESS_KEY: 'storage-key',
  STORAGE_SECRET_KEY: 'storage-secret',
  STORAGE_BUCKET: 'app-private',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'b'.repeat(32),
};

/** Production values that pass the other production checks. */
const production = {
  ...base,
  NODE_ENV: 'production',
  COOKIE_SECURE: 'true',
  REDIS_PASSWORD: 'r'.repeat(32),
  APP_FRONTEND_URL: 'https://app.example.co.id',
  DB_PASSWORD: 'd'.repeat(32),
  STORAGE_ACCESS_KEY: 'k'.repeat(16),
  STORAGE_SECRET_KEY: 's'.repeat(32),
};

function issues(env: Record<string, string>): string[] {
  const result = envSchema.safeParse(env);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
}

describe('env schema — IP allow-list', () => {
  it('is enabled by default and falls back to loopback outside production', () => {
    const config = buildConfiguration(envSchema.parse(base));
    expect(config.ipWhitelist).toEqual({ enabled: true, master: ['127.0.0.1', '::1'] });
  });

  it('accepts a list of IPs and CIDR networks', () => {
    const env = envSchema.parse({ ...base, IP_WHITELIST_MASTER: '10.20.0.0/16, 203.0.113.7,::1' });
    expect(env.IP_WHITELIST_MASTER).toEqual(['10.20.0.0/16', '203.0.113.7', '::1']);
  });

  it.each(['0.0.0.0/0', '10.0.0.5/8', 'localhost', '10.0.0.1,999.0.0.1'])(
    'rejects an invalid master entry: %s',
    (value) => {
      expect(issues({ ...base, IP_WHITELIST_MASTER: value })).toContain('IP_WHITELIST_MASTER');
    },
  );

  it('requires an explicit master list in production', () => {
    expect(issues(production)).toEqual(['IP_WHITELIST_MASTER']);
    expect(issues({ ...production, IP_WHITELIST_MASTER: '10.20.0.0/16' })).toEqual([]);
    expect(issues({ ...production, IP_WHITELIST_ENABLED: 'false' })).toEqual([]);
  });
});
