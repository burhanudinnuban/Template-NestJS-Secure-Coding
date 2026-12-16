import { type Env, envSchema, parseEnv } from './env.schema.js';

/** Development/test default of IP_WHITELIST_MASTER: requests from the same machine. */
const LOOPBACK_ADDRESSES = ['127.0.0.1', '::1'];

/**
 * Converts the flat, validated environment into a structured, typed configuration object.
 *
 * Usage inside any provider:
 *
 *   constructor(private readonly config: ConfigService<AppConfig, true>) {}
 *   const auth = this.config.get('auth', { infer: true });
 */
export function buildConfiguration(env: Env) {
  const isProduction = env.NODE_ENV === 'production';

  return {
    app: {
      env: env.NODE_ENV,
      isProduction,
      isDevelopment: env.NODE_ENV === 'development',
      name: env.APP_NAME,
      host: env.APP_HOST,
      port: env.APP_PORT,
      globalPrefix: env.APP_GLOBAL_PREFIX,
      trustProxy: parseTrustProxy(env.APP_TRUST_PROXY),
      bodyLimit: env.APP_BODY_LIMIT,
      requestTimeoutMs: env.APP_REQUEST_TIMEOUT_MS,
      corsOrigins: env.CORS_ORIGINS,
      frontendUrl: env.APP_FRONTEND_URL.replace(/\/+$/, ''),
      logLevel: env.LOG_LEVEL,
      defaultLanguage: env.DEFAULT_LANGUAGE,
    },
    swagger: {
      // Swagger is a development tool only. It is ALWAYS disabled in production,
      // regardless of SWAGGER_ENABLED, so the API surface is never published by mistake.
      enabled: env.SWAGGER_ENABLED && !isProduction,
      path: 'docs',
    },
    database: buildDatabaseConfig(env),
    redis: {
      host: env.REDIS_HOST,
      port: env.REDIS_PORT,
      password: env.REDIS_PASSWORD,
      db: env.REDIS_DB,
      tls: env.REDIS_TLS,
      keyPrefix: env.REDIS_KEY_PREFIX,
    },
    storage: {
      endpoint: env.STORAGE_ENDPOINT,
      region: env.STORAGE_REGION,
      accessKey: env.STORAGE_ACCESS_KEY,
      secretKey: env.STORAGE_SECRET_KEY,
      bucket: env.STORAGE_BUCKET,
      forcePathStyle: env.STORAGE_FORCE_PATH_STYLE,
      autoCreateBucket: env.STORAGE_AUTO_CREATE_BUCKET,
    },
    upload: {
      maxFileSizeBytes: Math.floor(env.UPLOAD_MAX_FILE_SIZE_MB * 1024 * 1024),
      allowedMimeTypes: env.UPLOAD_ALLOWED_MIME_TYPES,
    },
    /** Antivirus scan of uploads (ClamAV). Secure by default: on in production. */
    malwareScan: {
      enabled: env.MALWARE_SCAN_ENABLED ?? env.NODE_ENV === 'production',
      host: env.CLAMAV_HOST,
      port: env.CLAMAV_PORT,
      timeoutMs: env.CLAMAV_TIMEOUT_MS,
    },
    auth: {
      accessSecret: env.JWT_ACCESS_SECRET,
      refreshSecret: env.JWT_REFRESH_SECRET,
      accessTtlSeconds: env.JWT_ACCESS_TTL_SECONDS,
      refreshTtlSeconds: env.JWT_REFRESH_TTL_SECONDS,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      maxLoginAttempts: env.AUTH_MAX_LOGIN_ATTEMPTS,
      lockoutSeconds: env.AUTH_LOCKOUT_SECONDS,
      cookie: {
        secure: env.COOKIE_SECURE,
        domain: env.COOKIE_DOMAIN,
        sameSite: env.COOKIE_SAME_SITE,
      },
      mfa: {
        /**
         * Input key material only — MfaCryptoService derives separate keys from it (HKDF), so
         * the development fallback never reuses the JWT secret itself as a key.
         */
        keyMaterial: env.MFA_ENCRYPTION_KEY ?? env.JWT_ACCESS_SECRET,
        issuer: env.MFA_ISSUER ?? env.APP_NAME,
      },
    },
    /** Proof-of-work CAPTCHA (modules/captcha). */
    captcha: {
      enabled: env.CAPTCHA_ENABLED,
      maxNumber: env.CAPTCHA_MAX_NUMBER,
      ttlSeconds: env.CAPTCHA_TTL_SECONDS,
      /**
       * Input key material only: the challenge-signing key is derived from it with HKDF (own
       * purpose label), so it never equals the JWT secret. Challenges live minutes, so no
       * separate secret has to be managed; rotating JWT_ACCESS_SECRET only voids open ones.
       */
      keyMaterial: env.JWT_ACCESS_SECRET,
    },
    throttle: {
      ttlMs: env.THROTTLE_TTL_SECONDS * 1000,
      limit: env.THROTTLE_LIMIT,
    },
    ipWhitelist: {
      enabled: env.IP_WHITELIST_ENABLED,
      /** Always allowed, cannot be changed at runtime (validated in env.schema.ts). */
      master: env.IP_WHITELIST_MASTER ?? LOOPBACK_ADDRESSES,
    },
    monitoring: {
      /** Input key material for the audit HMAC chain (a separate key is derived with HKDF). */
      auditKeyMaterial: env.AUDIT_INTEGRITY_KEY ?? env.JWT_ACCESS_SECRET,
      analytics: {
        enabled: env.ANALYTICS_ENABLED,
        retentionDays: env.ANALYTICS_RETENTION_DAYS,
      },
      alerts: {
        enabled: env.SECURITY_ALERTS_ENABLED,
        recipient: env.SECURITY_ALERT_RECIPIENT ?? null,
      },
    },
    /** Security policy for every outbound call (per-integration settings live with the integration). */
    outbound: {
      allowedHosts: env.OUTBOUND_ALLOWED_HOSTS,
      maxResponseBytes: env.OUTBOUND_MAX_RESPONSE_BYTES,
    },
  };
}

export type AppConfig = ReturnType<typeof buildConfiguration>;
export type DatabaseConfig = AppConfig['database'];

type DatabaseEnv = Pick<
  Env,
  | 'DB_HOST'
  | 'DB_PORT'
  | 'DB_USERNAME'
  | 'DB_PASSWORD'
  | 'DB_NAME'
  | 'DB_SSL'
  | 'DB_SSL_REJECT_UNAUTHORIZED'
  | 'DB_LOGGING'
  | 'DB_POOL_MAX'
  | 'DB_MIGRATIONS_RUN'
>;

/** Exported separately so the TypeORM CLI (migrations) only needs the DB_* variables. */
export function buildDatabaseConfig(env: DatabaseEnv) {
  return {
    host: env.DB_HOST,
    port: env.DB_PORT,
    username: env.DB_USERNAME,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    ssl: env.DB_SSL,
    sslRejectUnauthorized: env.DB_SSL_REJECT_UNAUTHORIZED,
    logging: env.DB_LOGGING,
    poolMax: env.DB_POOL_MAX,
    migrationsRun: env.DB_MIGRATIONS_RUN,
  };
}

/** Express `trust proxy` accepts a boolean, a hop count, or a list of addresses/keywords. */
function parseTrustProxy(value: string): boolean | number | string {
  if (value === 'true') {
    return true;
  }
  if (value === 'false') {
    return false;
  }
  if (/^\d+$/.test(value)) {
    return Number(value);
  }
  return value;
}

/** Factory used by `ConfigModule.forRoot({ load: [configuration] })`. */
export const configuration = (): AppConfig => buildConfiguration(parseEnv(envSchema, process.env));
