// ESLint flat config — strict, type-aware TypeScript + security rules.
// Security-related rules are part of the secure coding standard — do not disable them
// without a code review explaining why (use an inline comment with justification).
// VS Code shows problems while typing and fixes + formats on save (.vscode/settings.json).
import eslint from '@eslint/js';
import { defineConfig } from 'eslint/config';
import prettier from 'eslint-config-prettier';
import security from 'eslint-plugin-security';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Imports that climb two or more folders are hard to read and break when files move.
// Same module: relative ('./dto/x.js', '../x.js'). Anything else: the #alias (package.json "imports").
const NO_DEEP_RELATIVE = {
  regex: String.raw`^(\.\./){2,}`,
  message:
    "Use an alias instead of '../../': #common/..., #config/..., #infrastructure/..., #modules/<name>/..., #integrations/... (see docs/MANUAL-CODING.md).",
};

export default defineConfig(
  { ignores: ['dist/**', 'coverage/**', 'node_modules/**', 'src/scripts/**', '*.config.ts'] },
  eslint.configs.recommended,
  // Strictest typescript-eslint presets (type-aware): unsafe `any`, floating promises,
  // unnecessary conditions, non-null assertions, deprecated APIs, ...
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  security.configs.recommended,
  prettier,
  {
    languageOptions: {
      globals: { ...globals.node },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // --- Secure coding ---
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-console': 'error', // use the injected Logger so logs are structured and redacted
      'security/detect-object-injection': 'off', // too many false positives with typed TS code
      'security/detect-non-literal-fs-filename': 'error',
      'security/detect-child-process': 'error',

      // --- Type safety ---
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      // `disabled || fallback` on booleans is a logical OR, not a default value.
      '@typescript-eslint/prefer-nullish-coalescing': [
        'error',
        { ignorePrimitives: { boolean: true } },
      ],
      // `while (true)` loops with an explicit break/return are allowed.
      '@typescript-eslint/no-unnecessary-condition': [
        'error',
        { allowConstantLoopConditions: 'only-allowed-literals' },
      ],
      '@typescript-eslint/no-confusing-void-expression': ['error', { ignoreArrowShorthand: true }],
      // Class properties keep explicit types: decorators (class-validator, Swagger, TypeORM)
      // read them through emitDecoratorMetadata — `page = 1` would be emitted as `Object`.
      '@typescript-eslint/no-inferrable-types': ['error', { ignoreProperties: true }],
      // NestJS modules are empty classes configured by their decorator.
      '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }],
      // Response DTO classes describe the JSON shape for Swagger; `fromEntity()` deliberately
      // returns plain objects (serialized as JSON, never used as class instances).
      '@typescript-eslint/no-unsafe-class-instance-assignment': 'off',
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports', disallowTypeAnnotations: false },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],

      // --- Readability ---
      'no-restricted-imports': ['error', { patterns: [NO_DEEP_RELATIVE] }],
      eqeqeq: ['error', 'always'],
      curly: ['error', 'all'],
      'prefer-const': 'error',
    },
  },
  {
    files: ['**/*.spec.ts', 'src/test/**/*.ts'],
    rules: {
      // Vitest globals are enabled (vitest.config.ts). Importing 'vitest' explicitly can load a
      // second copy on Windows (C: vs c: drive letter) and break the suite.
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'vitest', message: 'Use the Vitest globals (describe, it, expect, vi).' },
          ],
          patterns: [NO_DEEP_RELATIVE],
        },
      ],
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-empty-function': 'off',
      '@typescript-eslint/no-dynamic-delete': 'off',
      '@typescript-eslint/no-extraneous-class': 'off', // dummy controllers in guard tests
      '@typescript-eslint/no-misused-spread': 'off', // entity fixtures: `{ ...activeUser, isActive: false }`
      // Test fixtures read files from constant paths in the repository, never from input.
      'security/detect-non-literal-fs-filename': 'off',
      '@typescript-eslint/unbound-method': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
    },
  },
);
