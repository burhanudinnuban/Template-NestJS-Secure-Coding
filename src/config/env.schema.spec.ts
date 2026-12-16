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
  MFA_ENCRYPTION_KEY: 'm'.repeat(32),
  AUDIT_INTEGRITY_KEY: 'i'.repeat(32),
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

describe('env schema — database TLS in production', () => {
  const prod = { ...production, IP_WHITELIST_MASTER: '10.20.0.0/16' };

  it('requires TLS when the database is reached over the network', () => {
    expect(issues({ ...prod, DB_HOST: 'db.internal' })).toEqual(['DB_SSL']);
    expect(issues({ ...prod, DB_HOST: 'db.internal', DB_SSL: 'true' })).toEqual([]);
  });

  it.each(['localhost', '127.0.0.1', '::1', '/var/run/postgresql'])(
    'allows a plain connection that never leaves the machine: %s',
    (host) => {
      expect(issues({ ...prod, DB_HOST: host })).toEqual([]);
    },
  );

  it('refuses TLS without certificate verification', () => {
    expect(
      issues({
        ...prod,
        DB_HOST: 'db.internal',
        DB_SSL: 'true',
        DB_SSL_REJECT_UNAUTHORIZED: 'false',
      }),
    ).toEqual(['DB_SSL_REJECT_UNAUTHORIZED']);
  });

  it('does not apply outside production', () => {
    expect(issues({ ...base, DB_HOST: 'db.internal' })).toEqual([]);
  });
});

describe('env schema — MFA encryption key', () => {
  const prod = { ...production, IP_WHITELIST_MASTER: '10.20.0.0/16' };

  it('is required in production and must not reuse a JWT secret', () => {
    const { MFA_ENCRYPTION_KEY: _omitted, ...withoutKey } = prod;
    expect(issues(withoutKey)).toEqual(['MFA_ENCRYPTION_KEY']);
    expect(issues({ ...prod, MFA_ENCRYPTION_KEY: prod.JWT_ACCESS_SECRET })).toEqual([
      'MFA_ENCRYPTION_KEY',
    ]);
    expect(issues({ ...prod, MFA_ENCRYPTION_KEY: `change-me-${'x'.repeat(32)}` })).toEqual([
      'MFA_ENCRYPTION_KEY',
    ]);
  });

  it('falls back to key material from the JWT secret outside production', () => {
    const config = buildConfiguration(envSchema.parse(base));
    expect(config.auth.mfa).toEqual({
      keyMaterial: base.JWT_ACCESS_SECRET,
      issuer: 'secure-backend',
    });
  });
});

describe('env schema — monitoring', () => {
  const prod = { ...production, IP_WHITELIST_MASTER: '10.20.0.0/16' };

  it('requires its own audit integrity key in production', () => {
    const { AUDIT_INTEGRITY_KEY: _omitted, ...withoutKey } = prod;
    expect(issues(withoutKey)).toEqual(['AUDIT_INTEGRITY_KEY']);
    expect(issues({ ...prod, AUDIT_INTEGRITY_KEY: prod.MFA_ENCRYPTION_KEY })).toEqual([
      'AUDIT_INTEGRITY_KEY',
    ]);
    expect(issues(prod)).toEqual([]);
  });

  it('enables analytics and alerts by default with a 30-day retention', () => {
    const config = buildConfiguration(envSchema.parse(base));
    expect(config.monitoring).toEqual({
      auditKeyMaterial: base.JWT_ACCESS_SECRET,
      analytics: { enabled: true, retentionDays: 30 },
      alerts: { enabled: true, recipient: null },
    });
    expect(issues({ ...base, ANALYTICS_RETENTION_DAYS: '366' })).toEqual([
      'ANALYTICS_RETENTION_DAYS',
    ]);
  });
});

describe('env schema — antivirus scan of uploads', () => {
  it('is on by default in production only', () => {
    const productionEnv = { ...production, IP_WHITELIST_MASTER: '10.0.0.0/8', DB_SSL: 'true' };
    expect(issues(productionEnv)).toEqual([]);

    expect(buildConfiguration(envSchema.parse(productionEnv)).malwareScan).toEqual({
      enabled: true,
      host: 'localhost',
      port: 3310,
      timeoutMs: 30_000,
    });
    expect(buildConfiguration(envSchema.parse(base)).malwareScan.enabled).toBe(false);
  });

  it('can be switched explicitly', () => {
    const config = buildConfiguration(
      envSchema.parse({ ...base, MALWARE_SCAN_ENABLED: 'true', CLAMAV_HOST: 'clamav' }),
    );
    expect(config.malwareScan).toMatchObject({ enabled: true, host: 'clamav' });
    expect(issues({ ...base, CLAMAV_PORT: '70000' })).toEqual(['CLAMAV_PORT']);
  });
});

describe('env schema — proof-of-work CAPTCHA', () => {
  it('is on by default, keyed from the JWT secret material', () => {
    const config = buildConfiguration(envSchema.parse(base));

    expect(config.captcha).toEqual({
      enabled: true,
      maxNumber: 100_000,
      ttlSeconds: 300,
      keyMaterial: config.auth.accessSecret,
    });
  });

  it('keeps the difficulty and lifetime within safe bounds', () => {
    expect(issues({ ...base, CAPTCHA_MAX_NUMBER: '10' })).toEqual(['CAPTCHA_MAX_NUMBER']);
    expect(issues({ ...base, CAPTCHA_MAX_NUMBER: '99999999' })).toEqual(['CAPTCHA_MAX_NUMBER']);
    expect(issues({ ...base, CAPTCHA_TTL_SECONDS: '5' })).toEqual(['CAPTCHA_TTL_SECONDS']);
    expect(
      buildConfiguration(envSchema.parse({ ...base, CAPTCHA_ENABLED: 'false' })).captcha.enabled,
    ).toBe(false);
  });
});
