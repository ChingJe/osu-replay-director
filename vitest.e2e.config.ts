import { defineConfig } from 'vitest/config';

// End-to-end tests drive the built Electron app through Playwright.
// Run them with `npm run test:e2e`, which builds first and provides a display.
export default defineConfig({
  test: {
    include: ['e2e/**/*.e2e.ts'],
    environment: 'node',
    pool: 'forks',
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
