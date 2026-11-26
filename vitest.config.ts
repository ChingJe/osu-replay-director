import { availableParallelism } from 'node:os';
import { defineConfig } from 'vitest/config';

// Several suites replay whole beatmaps and are CPU-heavy; running one worker per
// core can starve the rest of the machine. At most 4 workers, and never more than the cores
// available (a two-core CI runner would otherwise be oversubscribed, which slows every
// timing-sensitive test). Override with VITEST_MAX_WORKERS.
const maxWorkers = Number(process.env.VITEST_MAX_WORKERS) || Math.min(4, availableParallelism());

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'e2e/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['test-support/global-setup.ts'],
    setupFiles: ['test-support/test-hooks-off.ts'],
    testTimeout: 60_000,
    maxWorkers,
    // Vitest hands tests empty CSS by default; tests read the design tokens and the themes.
    css: { include: [/tokens\.css/, /themes\.css/] },
  },
});
