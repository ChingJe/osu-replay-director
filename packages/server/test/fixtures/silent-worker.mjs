// A worker that never answers, for the tests of the inspector's time limit.
import { parentPort } from 'node:worker_threads';

parentPort.on('message', () => {});
// Loaded and listening, as a real worker says (see `worker-thread.ts`).
parentPort.postMessage({ workerReady: true });
