import { configDefaults, defineConfig } from 'vitest/config';
import { laneOf, serialLane } from './test-support/e2e-parallel.ts';
import { LongestFirst } from './test-support/longest-first.ts';

// A run with several workers (`ORD_E2E_WORKERS`, see `scripts/test-e2e.mjs`) takes the files in two
// passes: the ones that may share the machine, then the ones that run alone.
const lane = laneOf(process.env);
const serialFiles = serialLane().map((entry) => entry.file);

// End-to-end tests drive the built Electron app through Playwright.
// Run them with `npm run test:e2e`, which builds first and provides a display.
export default defineConfig({
  test: {
    include: lane === 'serial' ? serialFiles : ['e2e/**/*.e2e.ts'],
    exclude:
      lane === 'parallel' ? [...configDefaults.exclude, ...serialFiles] : configDefaults.exclude,
    globalSetup: ['e2e/e2e-preflight.ts'],
    setupFiles: ['e2e/e2e-worker-setup.ts'],
    environment: 'node',
    pool: 'forks',
    fileParallelism: false,
    // The files of a worker share one process and the modules it has loaded: loading them again
    // takes seconds a file. `e2e-worker-setup.ts` fails a file that leaves something in it.
    isolate: false,
    sequence: { sequencer: LongestFirst },
    testTimeout: 120_000,
    hookTimeout: 120_000,
    // `expect.poll` waits for the app to have done something; on a busy machine that can take far
    // longer than the default second.
    expect: { poll: { timeout: 20_000, interval: 50 } },
  },
});
