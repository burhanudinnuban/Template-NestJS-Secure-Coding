import { defaultServerConditions } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // `#common/...` imports resolve to src/ (package.json "imports", condition "source").
  // Without it Vite would pick the "default" target (dist/) and load a stale second copy.
  // Same list as Vitest's default (Vite's minus "module"), plus "source".
  ssr: {
    resolve: {
      conditions: ['source', ...defaultServerConditions.filter((c) => c !== 'module')],
    },
  },
  test: {
    globals: true,
    root: './',
    include: ['src/**/*.spec.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts', 'src/main.ts', 'src/**/migrations/**', 'src/**/seeds/**'],
    },
  },
});
