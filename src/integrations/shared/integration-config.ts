import { registerAs } from '@nestjs/config';
import type { z } from 'zod';
import { parseEnv } from '../../config/env.schema.js';

/**
 * Declares the configuration of ONE integration, next to its code — no central file to edit.
 *
 *  - The schema is validated when the integration module loads (fail fast at startup).
 *  - Error messages name the invalid variables but never print their values.
 *
 * @example
 *   // sap-erp.config.ts
 *   export const sapErpConfig = defineIntegrationConfig('sap-erp', schema);
 *   export type SapErpConfig = ConfigType<typeof sapErpConfig>;
 *
 *   // sap-erp.module.ts
 *   imports: [ConfigModule.forFeature(sapErpConfig)]
 *
 *   // anywhere in the integration
 *   constructor(@Inject(sapErpConfig.KEY) private readonly config: SapErpConfig) {}
 */
export function defineIntegrationConfig<TSchema extends z.ZodType<Record<string, unknown>>>(
  name: string,
  schema: TSchema,
) {
  return registerAs(`integration:${name}`, () =>
    parseEnv(schema, process.env, `integration "${name}"`),
  );
}

/**
 * Pre-processor that applies default values to unset (or empty) variables before
 * validation. Use with `z.preprocess(withEnvDefaults({...}), schema)`.
 */
export function withEnvDefaults(defaults: Record<string, string>) {
  return (env: unknown): Record<string, unknown> => {
    const source = (env ?? {}) as Record<string, unknown>;
    const result: Record<string, unknown> = { ...source };
    for (const [key, value] of Object.entries(defaults)) {
      if (source[key] === undefined || source[key] === '') {
        result[key] = value;
      }
    }
    return result;
  };
}
