import { VersioningType } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { DEFAULT_API_VERSION } from '../../common/versioning/api-version.js';
import { normalizeOpenApi, type OpenApiDocument } from './openapi-contract.js';

/**
 * Placeholder configuration so the document can be generated anywhere (CI without `.env`).
 * Preview mode never instantiates providers: nothing connects to these addresses.
 * Values already present in the environment win.
 */
const PLACEHOLDER_ENV: Record<string, string> = {
  DB_HOST: 'localhost',
  DB_USERNAME: 'contract',
  DB_PASSWORD: 'contract',
  DB_NAME: 'contract',
  REDIS_HOST: 'localhost',
  STORAGE_ENDPOINT: 'http://localhost:9000',
  STORAGE_ACCESS_KEY: 'contract',
  STORAGE_SECRET_KEY: 'contract-only',
  STORAGE_BUCKET: 'contract',
  JWT_ACCESS_SECRET: 'contract-test-only-access-placeholder-value',
  JWT_REFRESH_SECRET: 'contract-test-only-refresh-placeholder-value',
};

/** Builds the normalized OpenAPI contract of the current code, without database/Redis. */
export async function generateOpenApiContract(): Promise<OpenApiDocument> {
  for (const [key, value] of Object.entries(PLACEHOLDER_ENV)) {
    if (!process.env[key]) {
      vi.stubEnv(key, value);
    }
  }
  try {
    const { AppModule } = await import('../../app.module.js');
    const app = await NestFactory.create<NestExpressApplication>(AppModule, {
      preview: true,
      logger: false,
      abortOnError: false,
    });
    try {
      app.setGlobalPrefix('api');
      app.enableVersioning({ type: VersioningType.URI, defaultVersion: DEFAULT_API_VERSION });
      const document = SwaggerModule.createDocument(app, new DocumentBuilder().build());
      return normalizeOpenApi(document as unknown as OpenApiDocument);
    } finally {
      await app.close();
    }
  } finally {
    vi.unstubAllEnvs();
  }
}
