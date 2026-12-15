import { type INestApplication, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { AppConfig } from '../config/configuration.js';
import { authCookieNames } from '../modules/auth/auth.constants.js';

/**
 * Swagger / OpenAPI documentation — DEVELOPMENT ONLY.
 *
 * Enabled when SWAGGER_ENABLED=true AND NODE_ENV is not "production" (see
 * `configuration.ts`). In production it is never mounted, so the API surface is not
 * published.
 *
 * UI:   http://localhost:4000/api/docs
 * JSON: http://localhost:4000/api/docs-json  (import into Postman / generate clients)
 */
export function setupSwagger(app: INestApplication): void {
  const config = app.get<ConfigService<AppConfig, true>>(ConfigService);
  const swagger = config.get('swagger', { infer: true });
  if (!swagger.enabled) {
    return;
  }

  const { name, globalPrefix } = config.get('app', { infer: true });
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle(`${name} API`)
      .setDescription(
        [
          'Secure coding base API.',
          '',
          '**Authentication:** call `POST /api/v1/auth/login` — the session is stored in',
          'HttpOnly cookies and used automatically by the browser (and this page).',
          '',
          '**Language:** send `x-lang: en` or `Accept-Language: en` (default: `id`).',
        ].join('\n'),
      )
      .setVersion('1.0')
      .addCookieAuth(authCookieNames(false).accessToken)
      .addBearerAuth()
      .addGlobalParameters({
        name: 'x-lang',
        in: 'header',
        required: false,
        schema: { type: 'string', enum: ['id', 'en'] },
      })
      .build(),
  );

  const path = `${globalPrefix}/${swagger.path}`;
  SwaggerModule.setup(path, app, document, {
    jsonDocumentUrl: `${path}-json`,
    swaggerOptions: { persistAuthorization: false, withCredentials: true },
  });
  new Logger('Swagger').warn(`Swagger UI enabled at /${path} (development only)`);
}
