import { defineConfig } from 'vitest/config';

// `npm run api:contract:update` — regenerates api-contract/openapi.json from the code.
export default defineConfig({
  test: {
    globals: true,
    root: './',
    include: ['src/test/api-contract.spec.ts'],
    env: { API_CONTRACT_UPDATE: 'true' },
  },
});
