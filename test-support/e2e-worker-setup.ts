// Runs in every worker before each end-to-end test file (a run with one worker is not changed by
// it): a worker of a run with several draws on its own virtual display, and waits for free memory
// before it starts a file. See `test-support/e2e-parallel.ts`.
import { availableMemoryKb, displayOfWorker, waitForMemory } from './e2e-parallel.ts';

const display = displayOfWorker(process.env.ORD_E2E_DISPLAYS, process.env.VITEST_POOL_ID);
if (display !== null) process.env.DISPLAY = display;

const gate = Number(process.env.ORD_E2E_MEM_GATE_GB);
if (gate > 0) await waitForMemory(gate, availableMemoryKb);
