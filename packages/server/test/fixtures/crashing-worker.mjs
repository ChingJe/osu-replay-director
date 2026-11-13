// A worker that ends with an error when it is asked anything.
import { parentPort } from 'node:worker_threads';

parentPort.on('message', () => {
  throw new Error('boom');
});
// Loaded and listening, as a real worker says (see `worker-thread.ts`).
parentPort.postMessage({ workerReady: true });
