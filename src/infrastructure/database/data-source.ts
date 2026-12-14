/**
 * DataSource used ONLY by the TypeORM CLI (migration:generate / run / revert).
 * It runs from the compiled `dist/` folder — see `src/scripts/migration.mjs`.
 */
import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { buildDatabaseConfig } from '../../config/configuration.js';
import { databaseEnvSchema, parseEnv } from '../../config/env.schema.js';
import { buildTypeOrmOptions } from './typeorm.options.js';

if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

const env = parseEnv(databaseEnvSchema, process.env);
const entitiesGlob = join(import.meta.dirname, '..', '..', '**', '*.entity.js').replace(/\\/g, '/');

export default new DataSource({
  ...buildTypeOrmOptions(buildDatabaseConfig(env)),
  entities: [entitiesGlob],
});
