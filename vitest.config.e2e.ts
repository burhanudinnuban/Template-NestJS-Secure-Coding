import { defineConfig } from 'vitest/config';

// E2E tests need the infrastructure from docker-compose (postgres, redis, minio).
// Run `docker compose up -d` first, then `npm run test:e2e`.
export default defineConfig({
  test: {
    globals: true,
    root: './',
    include: ['src/test/**/*.e2e-spec.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    fileParallelism: false,
    env: { LOG_LEVEL: 'warn', SWAGGER_ENABLED: 'false' },
  },
});
