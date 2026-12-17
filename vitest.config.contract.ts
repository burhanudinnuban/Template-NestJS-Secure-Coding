import { defaultServerConditions } from 'vite';
import { defineConfig } from 'vitest/config';

// `npm run api:contract:update` — regenerates api-contract/openapi.json from the code.
export default defineConfig({
  // `#common/...` imports resolve to src/ (package.json "imports", condition "source").
  // Same list as Vitest's default (Vite's minus "module"), plus "source".
  ssr: {
    resolve: {
      conditions: ['source', ...defaultServerConditions.filter((c) => c !== 'module')],
    },
  },
  test: {
    globals: true,
    root: './',
    include: ['src/test/api-contract.spec.ts'],
    env: { API_CONTRACT_UPDATE: 'true' },
  },
});
