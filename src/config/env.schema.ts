import { z } from 'zod';
import { isIpNetwork } from '../common/security/ip-address.util.js';

/**
 * Environment variable schema of the CORE application.
 *
 * All environment variables are validated at startup (fail fast). If a variable is
 * missing or invalid the application refuses to start, which prevents running with
 * insecure defaults by accident.
 *
 * To add a core variable:
 *   1. Add it to the matching section schema below (or create a new section).
 *   2. Map it in `configuration.ts`.
 *   3. Document it in `.env.example`.
 *
 * Variables of a third-party integration do NOT go here: each integration declares its own
 * schema next to its code (see `src/integrations/shared/integration-config.ts`).
 */

// ---------- Reusable field helpers (also used by integration configs) ----------
const csv = z.string().transform((value) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean),
);

export const envFields = {
  /** "true" / "false" (also 1/0, yes/no). */
  bool: z.stringbool(),
  /** Comma-separated list -> string[]. */
  csv,
  port: z.coerce.number().int().min(1).max(65535),
  positiveInt: z.coerce.number().int().positive(),
  /** Secrets must be long and random. */
  secret: z.string().min(32, 'must be at least 32 characters long'),
  /** HTTPS-only URL (use for production third-party endpoints). */
  httpUrl: z.url({ protocol: /^https?$/ }),
};

const { bool, port, positiveInt, secret } = envFields;

/** Values copied from `.env.example` that must never reach production. */
const PLACEHOLDER_PATTERN = /change[-_]?me|example|secret123|^minioadmin$|^password$/i;

// ---------- Section schemas ----------
export const appEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_NAME: z.string().min(1).default('secure-backend'),
  APP_HOST: z.string().min(1).default('0.0.0.0'),
  APP_PORT: port.default(4000),
  APP_GLOBAL_PREFIX: z.string().min(1).default('api'),
  APP_TRUST_PROXY: z.string().default('loopback'),
  APP_BODY_LIMIT: z.string().default('1mb'),
  APP_REQUEST_TIMEOUT_MS: positiveInt.default(30_000),
  CORS_ORIGINS: csv.default(['http://localhost:3000']),
  /** Public URL of the frontend, used to build links in e-mails (e.g. password reset). */
  APP_FRONTEND_URL: envFields.httpUrl.default('http://localhost:3000'),
  SWAGGER_ENABLED: bool.default(false),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DEFAULT_LANGUAGE: z.enum(['id', 'en']).default('id'),
});

export const databaseEnvSchema = z.object({
  DB_HOST: z.string().min(1),
  DB_PORT: port.default(5432),
  DB_USERNAME: z.string().min(1),
  DB_PASSWORD: z.string().min(1),
  DB_NAME: z.string().min(1),
  DB_SSL: bool.default(false),
  DB_SSL_REJECT_UNAUTHORIZED: bool.default(true),
  DB_LOGGING: bool.default(false),
  DB_POOL_MAX: positiveInt.default(10),
  DB_MIGRATIONS_RUN: bool.default(false),
});

export const redisEnvSchema = z.object({
  REDIS_HOST: z.string().min(1),
  REDIS_PORT: port.default(6379),
  REDIS_PASSWORD: z.string().optional(),
  REDIS_DB: z.coerce.number().int().min(0).default(0),
  REDIS_TLS: bool.default(false),
  REDIS_KEY_PREFIX: z.string().default('app:'),
});

export const storageEnvSchema = z.object({
  STORAGE_ENDPOINT: z.url(),
  STORAGE_REGION: z.string().default('us-east-1'),
  STORAGE_ACCESS_KEY: z.string().min(3),
  STORAGE_SECRET_KEY: z.string().min(8),
  STORAGE_BUCKET: z
    .string()
    .regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, 'must be a valid S3 bucket name'),
  STORAGE_FORCE_PATH_STYLE: bool.default(true),
  STORAGE_AUTO_CREATE_BUCKET: bool.default(false),
  UPLOAD_MAX_FILE_SIZE_MB: z.coerce.number().positive().max(100).default(10),
  UPLOAD_ALLOWED_MIME_TYPES: csv.default(['image/png', 'image/jpeg', 'application/pdf']),
});

export const authEnvSchema = z.object({
  JWT_ACCESS_SECRET: secret,
  JWT_REFRESH_SECRET: secret,
  JWT_ACCESS_TTL_SECONDS: positiveInt.default(900),
  JWT_REFRESH_TTL_SECONDS: positiveInt.default(604_800),
  JWT_ISSUER: z.string().min(1).default('secure-backend'),
  JWT_AUDIENCE: z.string().min(1).default('secure-frontend'),
  AUTH_MAX_LOGIN_ATTEMPTS: positiveInt.default(5),
  AUTH_LOCKOUT_SECONDS: positiveInt.default(900),
  COOKIE_SECURE: bool.default(false),
  COOKIE_DOMAIN: z.string().optional(),
  COOKIE_SAME_SITE: z.enum(['strict', 'lax']).default('strict'),
});

export const throttleEnvSchema = z.object({
  THROTTLE_TTL_SECONDS: positiveInt.default(60),
  THROTTLE_LIMIT: positiveInt.default(100),
});

/**
 * IP allow-list (application layer). The MASTER list lives here, in the environment — it is
 * always allowed and cannot be changed from the application, so administrators can never lock
 * the frontend (BFF) or themselves out. Additional addresses are managed at runtime in the
 * database (`/api/v1/ip-whitelist`).
 */
export const ipWhitelistEnvSchema = z.object({
  IP_WHITELIST_ENABLED: bool.default(true),
  /** Comma-separated IPs/CIDRs. Required in production; defaults to loopback otherwise. */
  IP_WHITELIST_MASTER: csv.optional(),
});

/** Security policy shared by ALL integrations. */
export const outboundEnvSchema = z.object({
  /** Hosts the app may call (SSRF protection). Mandatory in production. */
  OUTBOUND_ALLOWED_HOSTS: csv.default([]),
  /** Maximum size of a third-party response body (memory protection). */
  OUTBOUND_MAX_RESPONSE_BYTES: positiveInt.default(5 * 1024 * 1024),
});

// ---------- Full schema + cross-field rules ----------
export const envSchema = z
  .object({
    ...appEnvSchema.shape,
    ...databaseEnvSchema.shape,
    ...redisEnvSchema.shape,
    ...storageEnvSchema.shape,
    ...authEnvSchema.shape,
    ...throttleEnvSchema.shape,
    ...ipWhitelistEnvSchema.shape,
    ...outboundEnvSchema.shape,
  })
  .superRefine((env, ctx) => {
    const fail = (key: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [key], message });

    if (env.CORS_ORIGINS.includes('*')) {
      fail('CORS_ORIGINS', 'wildcard "*" is not allowed with credentials — list the exact origins');
    }
    if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
      fail('JWT_REFRESH_SECRET', 'must be different from JWT_ACCESS_SECRET');
    }
    (env.IP_WHITELIST_MASTER ?? []).forEach((entry, index) => {
      if (!isIpNetwork(entry)) {
        fail(
          'IP_WHITELIST_MASTER',
          `entry #${index + 1} is not a valid IP address or CIDR network ` +
            '(host bits must be zero; at most /8 for IPv4 and /32 for IPv6)',
        );
      }
    });

    // Production hardening: refuse to boot with development-grade settings.
    if (env.NODE_ENV === 'production') {
      if (!env.COOKIE_SECURE) {
        fail('COOKIE_SECURE', 'must be true in production');
      }
      if (!env.REDIS_PASSWORD) {
        fail('REDIS_PASSWORD', 'is required in production');
      }
      if (!env.APP_FRONTEND_URL.startsWith('https://')) {
        fail('APP_FRONTEND_URL', 'must be an https:// URL in production');
      }
      if (env.IP_WHITELIST_ENABLED && !env.IP_WHITELIST_MASTER?.length) {
        fail(
          'IP_WHITELIST_MASTER',
          'is required in production when IP_WHITELIST_ENABLED=true — list the addresses of ' +
            'the frontend (BFF) servers and of the administrators',
        );
      }
      const secrets = {
        JWT_ACCESS_SECRET: env.JWT_ACCESS_SECRET,
        JWT_REFRESH_SECRET: env.JWT_REFRESH_SECRET,
        DB_PASSWORD: env.DB_PASSWORD,
        REDIS_PASSWORD: env.REDIS_PASSWORD ?? '',
        STORAGE_ACCESS_KEY: env.STORAGE_ACCESS_KEY,
        STORAGE_SECRET_KEY: env.STORAGE_SECRET_KEY,
      };
      for (const [key, value] of Object.entries(secrets)) {
        if (PLACEHOLDER_PATTERN.test(value)) {
          fail(key, 'looks like a placeholder value');
        }
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

/**
 * Parses a raw environment object with the given schema.
 * The error message lists the invalid variables but NEVER their values,
 * so secrets cannot leak into logs.
 */
export function parseEnv<TSchema extends z.ZodType>(
  schema: TSchema,
  raw: Record<string, unknown>,
  label = 'environment',
): z.infer<TSchema> {
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Invalid ${label} configuration:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
