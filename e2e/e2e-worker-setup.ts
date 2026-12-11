// Runs in every worker before each end-to-end test file (a run with one worker is not changed by
// it): a worker of a run with several draws on its own virtual display, and waits for free memory
// before it starts a file. See `test-support/e2e-parallel.ts`.
import { displayOfWorker, holdUntilMemory } from '../test-support/e2e-parallel.ts';

const display = displayOfWorker(process.env.ORD_E2E_DISPLAYS, process.env.VITEST_POOL_ID);
if (display !== null) process.env.DISPLAY = display;

await holdUntilMemory(process.env);
