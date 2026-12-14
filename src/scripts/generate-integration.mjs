#!/usr/bin/env node
/**
 * Scaffolds a third-party integration that follows the standard (port & adapter):
 *
 *   npm run generate:integration -- sap-erp              # outbound only
 *   npm run generate:integration -- sap-erp --webhook    # + inbound, signed webhook endpoint
 *
 * Generated (src/integrations/<name>/):
 *   <name>.config.ts        own env variables, validated at startup (driver: mock | http)
 *   <name>.gateway.ts       PORT: what the app needs from the third party (domain types)
 *   <name>.schemas.ts       zod schemas of the vendor's payloads (untrusted input)
 *   adapters/*-http         real adapter (resilient HTTP client, schema-validated responses)
 *   adapters/*-mock         offline adapter for development and tests (default)
 *   <name>.module.ts        picks the adapter from <NAME>_DRIVER
 *   <name>-webhook.controller.ts   (--webhook) verified inbound endpoint
 *   *.spec.ts               unit tests
 * and registers it in src/integrations/index.ts and .env.example.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..', '..');
const INTEGRATIONS = join(ROOT, 'src', 'integrations');

const args = process.argv.slice(2);
const name = args[0];
const withWebhook = args.includes('--webhook');
if (!name || !/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name) || ['shared', 'index'].includes(name)) {
  console.error('Usage: npm run generate:integration -- <kebab-case-name> [--webhook]');
  console.error('Example: npm run generate:integration -- sap-erp --webhook');
  process.exit(1);
}

const pascal = name
  .split('-')
  .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
  .join('');
const camel = pascal.charAt(0).toLowerCase() + pascal.slice(1);
const ENV = name.replaceAll('-', '_').toUpperCase(); // SAP_ERP
const title = name
  .split('-')
  .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
  .join(' ');

const dir = join(INTEGRATIONS, name);
if (existsSync(dir)) {
  console.error(`Integration "${name}" already exists: ${relative(ROOT, dir)}`);
  process.exit(1);
}

const webhookSecretField = withWebhook
  ? `\n        /** Shared secret to verify inbound webhooks. Unset = webhook endpoint disabled. */\n        ${ENV}_WEBHOOK_SECRET: envFields.secret.optional(),`
  : '';
const webhookSecretValue = withWebhook ? `, webhookSecret: env.${ENV}_WEBHOOK_SECRET` : '';

const files = {
  [`${name}.config.ts`]: `import type { ConfigType } from '@nestjs/config';
import { z } from 'zod';
import { envFields } from '../../config/env.schema.js';
import { defineIntegrationConfig, withEnvDefaults } from '../shared/integration-config.js';

/**
 * Environment variables of the ${title} integration — validated at startup.
 *
 *   ${ENV}_DRIVER=mock   (default) offline adapter, no external calls
 *   ${ENV}_DRIVER=http   real API: ${ENV}_BASE_URL and ${ENV}_API_KEY are then required
 *
 * Remember to add the host of ${ENV}_BASE_URL to OUTBOUND_ALLOWED_HOSTS.
 */
const schema = z
  .preprocess(
    withEnvDefaults({ ${ENV}_DRIVER: 'mock', ${ENV}_TIMEOUT_MS: '10000' }),
    z.discriminatedUnion('${ENV}_DRIVER', [
      z.object({
        ${ENV}_DRIVER: z.literal('mock'),${webhookSecretField}
      }),
      z.object({
        ${ENV}_DRIVER: z.literal('http'),
        ${ENV}_BASE_URL: envFields.httpUrl,
        /** Issued by the vendor. Stored in the secret manager, never in code. */
        ${ENV}_API_KEY: z.string().min(16, 'looks too short for an API key'),
        ${ENV}_TIMEOUT_MS: envFields.positiveInt.max(60_000),${webhookSecretField}
      }),
    ]),
  )
  .transform((env) =>
    env.${ENV}_DRIVER === 'http'
      ? {
          driver: 'http' as const,
          baseUrl: env.${ENV}_BASE_URL,
          apiKey: env.${ENV}_API_KEY,
          timeoutMs: env.${ENV}_TIMEOUT_MS${webhookSecretValue},
        }
      : { driver: 'mock' as const${webhookSecretValue} },
  );

export const ${camel}Config = defineIntegrationConfig('${name}', schema);
export type ${pascal}Config = ConfigType<typeof ${camel}Config>;
`,

  [`${name}.gateway.ts`]: `/**
 * Data as OUR application uses it — independent of the vendor's format.
 * Adapters translate vendor payloads into these types.
 */
export interface ${pascal}Record {
  id: string;
  name: string;
  updatedAt: Date;
}

/**
 * PORT — everything the application needs from ${title}.
 *
 * Business code injects \`${pascal}Gateway\` and never sees the vendor API, so the vendor
 * (or its API version) can change by writing a new adapter only.
 */
export abstract class ${pascal}Gateway {
  abstract getRecord(id: string): Promise<${pascal}Record>;
}
`,

  [`${name}.schemas.ts`]: `import { z } from 'zod';

/**
 * Shapes of the payloads exchanged with ${title}. Data from a third party is UNTRUSTED
 * input: anything that does not match is rejected. Keep string lengths bounded.
 * Adjust these to the vendor's API documentation.
 */
export const ${camel}RecordResponseSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().max(255),
  updated_at: z.iso.datetime({ offset: true }),
});
${
  withWebhook
    ? `
/** Body of an inbound webhook event sent by ${title}. */
export const ${camel}WebhookEventSchema = z.object({
  id: z.string().min(1).max(128),
  type: z.string().min(1).max(64),
  data: z.record(z.string(), z.unknown()),
});

export type ${pascal}WebhookEvent = z.infer<typeof ${camel}WebhookEventSchema>;
`
    : ''
}`,

  [`adapters/${name}-http.gateway.ts`]: `import type { HttpClientFactory } from '../../../infrastructure/http-client/http-client.factory.js';
import type { ResilientHttpClient } from '../../../infrastructure/http-client/resilient-http.client.js';
import { ${pascal}Gateway, type ${pascal}Record } from '../${name}.gateway.js';
import { ${camel}RecordResponseSchema } from '../${name}.schemas.js';

/** Ids travel in the URL path: accept a strict format only (no "..", "/", ...). */
const RECORD_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export interface ${pascal}HttpSettings {
  baseUrl: string;
  apiKey: string;
  timeoutMs: number;
}

/**
 * Real adapter. The resilient client provides timeout, retry with backoff, circuit breaker,
 * SSRF protection and a response size limit; every response is validated with a schema.
 */
export class ${pascal}HttpGateway extends ${pascal}Gateway {
  private readonly client: ResilientHttpClient;

  constructor(httpClients: HttpClientFactory, settings: ${pascal}HttpSettings) {
    super();
    this.client = httpClients.create({
      name: '${name}',
      baseUrl: settings.baseUrl,
      timeoutMs: settings.timeoutMs,
      // Adjust to the vendor's auth scheme. Header values are never logged.
      defaultHeaders: { authorization: \`Bearer \${settings.apiKey}\` },
    });
  }

  async getRecord(id: string): Promise<${pascal}Record> {
    if (!RECORD_ID_PATTERN.test(id)) {
      // Validate ids in the request DTO as well; this is the last line of defence.
      throw new Error('Invalid ${title} record id');
    }
    const { data } = await this.client.get(\`records/\${encodeURIComponent(id)}\`, {
      schema: ${camel}RecordResponseSchema,
    });
    // Map the vendor format to our own model.
    return { id: data.id, name: data.name, updatedAt: new Date(data.updated_at) };
  }
}
`,

  [`adapters/${name}-mock.gateway.ts`]: `import { ${pascal}Gateway, type ${pascal}Record } from '../${name}.gateway.js';

/** Offline adapter for development and tests: no network calls, predictable data. */
export class ${pascal}MockGateway extends ${pascal}Gateway {
  getRecord(id: string): Promise<${pascal}Record> {
    return Promise.resolve({ id, name: \`Mock ${title} record \${id}\`, updatedAt: new Date(0) });
  }
}
`,

  [`adapters/${name}-http.gateway.spec.ts`]: `import type { LoggerService } from '@nestjs/common';
import type { HttpClientFactory } from '../../../infrastructure/http-client/http-client.factory.js';
import type { HttpClientOptions } from '../../../infrastructure/http-client/http-client.types.js';
import { ResilientHttpClient } from '../../../infrastructure/http-client/resilient-http.client.js';
import { ${pascal}HttpGateway } from './${name}-http.gateway.js';

const silentLogger: LoggerService = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };

function gatewayWith(fetchFn: typeof fetch) {
  const httpClients = {
    create: (options: HttpClientOptions) =>
      new ResilientHttpClient({ ...options, retries: 0 }, silentLogger, fetchFn),
  };
  return new ${pascal}HttpGateway(httpClients as unknown as HttpClientFactory, {
    baseUrl: 'https://${name}.example.com/api',
    apiKey: 'k'.repeat(24),
    timeoutMs: 1_000,
  });
}

const json = (body: unknown) =>
  Promise.resolve(
    new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } }),
  );

describe('${pascal}HttpGateway', () => {
  it('maps the vendor response to our model', async () => {
    const fetchFn = vi.fn<typeof fetch>(() =>
      json({ id: 'A-1', name: 'Record', updated_at: '2026-01-01T00:00:00Z' }),
    );

    const record = await gatewayWith(fetchFn).getRecord('A-1');

    expect(record).toEqual({ id: 'A-1', name: 'Record', updatedAt: new Date('2026-01-01T00:00:00Z') });
    expect((fetchFn.mock.calls[0]?.[0] as URL).href).toBe('https://${name}.example.com/api/records/A-1');
  });

  it('refuses ids that could reach another endpoint', async () => {
    const fetchFn = vi.fn<typeof fetch>();

    await expect(gatewayWith(fetchFn).getRecord('..')).rejects.toThrow(/Invalid/);
    await expect(gatewayWith(fetchFn).getRecord('a/../../admin')).rejects.toThrow(/Invalid/);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('rejects an unexpected vendor response', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => json({ id: 1, name: null }));

    await expect(gatewayWith(fetchFn).getRecord('1')).rejects.toThrow(/unexpected response shape/);
  });
});
`,

  [`${name}.module.ts`]: `import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HttpClientFactory } from '../../infrastructure/http-client/http-client.factory.js';
import { ${pascal}HttpGateway } from './adapters/${name}-http.gateway.js';
import { ${pascal}MockGateway } from './adapters/${name}-mock.gateway.js';
import { type ${pascal}Config, ${camel}Config } from './${name}.config.js';
import { ${pascal}Gateway } from './${name}.gateway.js';
${withWebhook ? `import { ${pascal}WebhookController } from './${name}-webhook.controller.js';\n` : ''}
/**
 * ${title} integration. Inject \`${pascal}Gateway\` wherever it is needed (import this module).
 */
@Module({
  imports: [ConfigModule.forFeature(${camel}Config)],${withWebhook ? `\n  controllers: [${pascal}WebhookController],` : ''}
  providers: [
    {
      provide: ${pascal}Gateway,
      inject: [${camel}Config.KEY, HttpClientFactory],
      useFactory: (config: ${pascal}Config, httpClients: HttpClientFactory): ${pascal}Gateway => {
        if (config.driver === 'http') {
          return new ${pascal}HttpGateway(httpClients, config);
        }
        if (process.env.NODE_ENV === 'production') {
          // Fail closed: production must never run on fake data by accident.
          throw new Error('${ENV}_DRIVER=mock is not allowed in production — configure the http driver');
        }
        return new ${pascal}MockGateway();
      },
    },
  ],
  exports: [${pascal}Gateway],
})
export class ${pascal}Module {}
`,
};

if (withWebhook) {
  files[`${name}.events.ts`] = `/** Domain events emitted by the ${title} integration. React with \`@OnEvent(...)\`. */
export const ${ENV}_EVENTS = {
  WEBHOOK_RECEIVED: '${name}.webhook.received',
} as const;
`;

  files[`${name}-webhook.controller.ts`] = `import { Controller, Headers, Inject, Logger, Post, Req } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ApiAcceptedResponse } from '@nestjs/swagger';
import type { Request } from 'express';
import { WebhookEndpoint } from '../shared/webhooks/webhook-endpoint.decorator.js';
import { WebhookErrors } from '../shared/webhooks/webhook.errors.js';
import { WebhookVerifier } from '../shared/webhooks/webhook-verifier.service.js';
import { type ${pascal}Config, ${camel}Config } from './${name}.config.js';
import { ${ENV}_EVENTS } from './${name}.events.js';
import { ${camel}WebhookEventSchema } from './${name}.schemas.js';

/**
 * Inbound webhook: POST /api/v1/webhooks/${name}
 *
 * The sender signs each request (see WebhookVerifier):
 *   x-webhook-timestamp: <unix seconds>
 *   x-webhook-signature: sha256=HMAC_SHA256(${ENV}_WEBHOOK_SECRET, \`\${timestamp}.\${rawBody}\`)
 *
 * Order matters: verify the signature, validate the body, de-duplicate on the event id
 * from the SIGNED body (never on an unsigned header), then hand it off asynchronously.
 */
@Controller({ path: 'webhooks/${name}', version: '1' })
export class ${pascal}WebhookController {
  private readonly logger = new Logger(${pascal}WebhookController.name);

  constructor(
    private readonly verifier: WebhookVerifier,
    private readonly events: EventEmitter2,
    @Inject(${camel}Config.KEY) private readonly config: ${pascal}Config,
  ) {}

  @Post()
  @WebhookEndpoint()
  @ApiAcceptedResponse({ description: 'Event accepted for processing' })
  async receive(
    @Req() request: RawBodyRequest<Request>,
    @Headers('x-webhook-signature') signature: string | undefined,
    @Headers('x-webhook-timestamp') timestamp: string | undefined,
  ): Promise<{ received: true }> {
    await this.verifier.verify({
      source: '${name}',
      secret: this.config.webhookSecret,
      rawBody: request.rawBody,
      signature,
      timestamp,
    });

    const event = ${camel}WebhookEventSchema.safeParse(request.body);
    if (!event.success) {
      throw WebhookErrors.invalidPayload();
    }

    // A retried event is acknowledged again but processed only once.
    if (!(await this.verifier.claimEvent('${name}', event.data.id))) {
      return { received: true };
    }

    this.logger.log(\`Webhook event \${event.data.type} accepted\`);
    // Acknowledge fast; process in @OnEvent listeners or push to a queue for retries.
    this.events.emit(${ENV}_EVENTS.WEBHOOK_RECEIVED, event.data);
    return { received: true };
  }
}
`;
}

for (const [file, content] of Object.entries(files)) {
  const target = join(dir, file);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

// ---------- Registration ----------
insertAtMarker(
  join(INTEGRATIONS, 'index.ts'),
  '// <generator:imports>',
  `import { ${pascal}Module } from './${name}/${name}.module.js';`,
);
insertAtMarker(join(INTEGRATIONS, 'index.ts'), '  // <generator:modules>', `  ${pascal}Module,`);
insertAtMarker(
  join(ROOT, '.env.example'),
  '# <generator:integrations-env>',
  [
    `# ${title} — mock = offline adapter (default) | http = real API (add its host to OUTBOUND_ALLOWED_HOSTS)`,
    `${ENV}_DRIVER=mock`,
    `# ${ENV}_BASE_URL=https://${name}.example.com/api`,
    `# ${ENV}_API_KEY=`,
    `# ${ENV}_TIMEOUT_MS=10000`,
    ...(withWebhook ? [`# ${ENV}_WEBHOOK_SECRET=`] : []),
    '',
  ].join('\n'),
);

spawnSync(
  process.execPath,
  [join(ROOT, 'node_modules', 'prettier', 'bin', 'prettier.cjs'), '--write', dir, '--log-level', 'warn'],
  { cwd: ROOT, stdio: 'inherit' },
);

console.log(`\nIntegration "${name}" created in ${relative(ROOT, dir)}`);
console.log('\nNext steps:');
console.log(`  1. Shape ${name}.gateway.ts (what the app needs) and ${name}.schemas.ts (vendor payloads).`);
console.log(`  2. Implement adapters/${name}-http.gateway.ts against the vendor API docs.`);
console.log(`  3. Import ${pascal}Module where needed and inject ${pascal}Gateway.`);
console.log(`  4. Production: ${ENV}_DRIVER=http, ${ENV}_BASE_URL, ${ENV}_API_KEY from the secret manager,`);
console.log('     and the vendor host in OUTBOUND_ALLOWED_HOSTS.');
if (withWebhook) {
  console.log(`  5. Share ${ENV}_WEBHOOK_SECRET with the vendor; endpoint: POST /api/v1/webhooks/${name}`);
}

function insertAtMarker(file, marker, text) {
  const source = readFileSync(file, 'utf8');
  if (!source.includes(marker)) {
    console.error(`Marker "${marker.trim()}" not found in ${relative(ROOT, file)} — register manually.`);
    return;
  }
  writeFileSync(file, source.replace(marker, `${text}\n${marker}`));
}
