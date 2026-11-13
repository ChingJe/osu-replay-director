// A worker whose script takes a while to load, then says it is ready (see `worker-thread.ts`).
import { parentPort } from 'node:worker_threads';

await new Promise((resolve) => setTimeout(resolve, 150));
parentPort.on('message', () => {});
parentPort.postMessage({ workerReady: true });
