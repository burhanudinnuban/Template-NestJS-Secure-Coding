import type { DataSourceOptions } from 'typeorm';
import type { DatabaseConfig } from '../../config/configuration.js';
import { MIGRATIONS } from './migrations/index.js';

/**
 * TypeORM options shared by the Nest app and the TypeORM CLI (migrations).
 *
 * `synchronize` is ALWAYS false: schema changes must go through reviewed migrations.
 */
export function buildTypeOrmOptions(db: DatabaseConfig): DataSourceOptions {
  return {
    type: 'postgres',
    host: db.host,
    port: db.port,
    username: db.username,
    password: db.password,
    database: db.database,
    ssl: db.ssl ? { rejectUnauthorized: db.sslRejectUnauthorized } : false,
    logging: db.logging ? ['query', 'error', 'warn'] : ['error'],
    synchronize: false,
    // gen_random_uuid() is built into PostgreSQL 13+: no extension (and no superuser) needed.
    uuidExtension: 'pgcrypto',
    installExtensions: false,
    migrationsRun: db.migrationsRun,
    migrations: MIGRATIONS,
    migrationsTableName: 'typeorm_migrations',
    extra: {
      max: db.poolMax,
      // Kill runaway queries instead of letting them hold connections forever.
      statement_timeout: 30_000,
    },
  };
}
