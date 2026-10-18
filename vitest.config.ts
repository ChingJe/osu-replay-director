import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['test-support/global-setup.ts'],
    testTimeout: 60_000,
  },
});
