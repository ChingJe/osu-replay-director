// Runs before each end-to-end test file. A worker of a run with several draws on its own virtual
// display and waits for free memory before it starts a file (`test-support/e2e-parallel.ts`).
import { afterAll } from 'vitest';
import { displayOfWorker, holdUntilMemory } from '../test-support/e2e-parallel.ts';
import { watchLeftovers } from '../test-support/worker-leftovers.ts';

const display = displayOfWorker(process.env.ORD_E2E_DISPLAYS, process.env.VITEST_POOL_ID);
if (display !== null) process.env.DISPLAY = display;

await holdUntilMemory(process.env);

// The files of a worker share its process (`isolate: false`). Vitest runs the `afterAll` hooks
// last registered first, so this one sees what is left after the file's own.
const watch = watchLeftovers();
afterAll(async () => {
  const left = await watch.finish();
  if (left.length > 0) {
    throw new Error(
      `This test file left behind what the next file would have found: ${left.join('; ')}. ` +
        'Put it back, or close it, in an afterAll of the file.',
    );
  }
});
