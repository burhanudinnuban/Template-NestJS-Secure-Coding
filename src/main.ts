import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { setupApp } from './bootstrap/setup-app.js';
import { setupSwagger } from './bootstrap/setup-swagger.js';
import type { AppConfig } from './config/configuration.js';

async function bootstrap(): Promise<void> {
  // rawBody: keeps the exact request bytes, needed to verify webhook signatures.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    rawBody: true,
  });

  setupApp(app);
  setupSwagger(app);

  const config = app.get<ConfigService<AppConfig, true>>(ConfigService);
  const { host, port, globalPrefix, env } = config.get('app', { infer: true });
  await app.listen(port, host);

  app.get(Logger).log(`API (${env}) listening on http://${host}:${port}/${globalPrefix}`);
}

await bootstrap();
