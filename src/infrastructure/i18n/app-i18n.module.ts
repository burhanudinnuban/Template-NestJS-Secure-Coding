import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AcceptLanguageResolver, HeaderResolver, I18nModule, QueryResolver } from 'nestjs-i18n';
import type { AppConfig } from '../../config/configuration.js';

export const SUPPORTED_LANGUAGES = ['id', 'en'] as const;

/**
 * Multi-language support. Translations live in `src/i18n/<lang>/<namespace>.json`.
 *
 * The request language is resolved in this order:
 *   1. `?lang=en` query parameter
 *   2. `x-lang` header
 *   3. `Accept-Language` header
 *   4. DEFAULT_LANGUAGE
 */
@Module({
  imports: [
    I18nModule.forRootAsync({
      imports: [],
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig, true>) => ({
        fallbackLanguage: config.get('app.defaultLanguage', { infer: true }),
        fallbacks: { 'id-*': 'id', 'in-*': 'id', 'en-*': 'en' },
        loaderOptions: {
          path: join(import.meta.dirname, '..', '..', 'i18n'),
          watch: false,
        },
        logging: false,
      }),
      resolvers: [
        { use: QueryResolver, options: ['lang'] },
        new HeaderResolver(['x-lang']),
        AcceptLanguageResolver,
      ],
    }),
  ],
})
export class AppI18nModule {}
