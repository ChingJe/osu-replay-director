import { availableParallelism } from 'node:os';
import { defineConfig } from 'vitest/config';

// Several suites replay whole beatmaps and are CPU-heavy, so the workers are capped instead of
// one per core, which would starve the rest of the machine. At most 8 workers, and never more
// than the cores available (a small CI runner would otherwise be oversubscribed, which slows
// every timing-sensitive test). Eight workers peak at about 4 GB of memory over the whole
// suite. Override with VITEST_MAX_WORKERS.
const maxWorkers = Number(process.env.VITEST_MAX_WORKERS) || Math.min(8, availableParallelism());

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'scripts/test/**/*.test.ts', 'e2e/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['test-support/global-setup.ts'],
    setupFiles: ['test-support/test-hooks-off.ts', 'test-support/undrawn-packs.ts'],
    testTimeout: 60_000,
    maxWorkers,
    // Vitest hands tests empty CSS by default; tests read the design tokens and the themes.
    css: { include: [/tokens\.css/, /themes\.css/] },
  },
});
