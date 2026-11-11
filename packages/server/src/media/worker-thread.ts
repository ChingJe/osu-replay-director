/**
 * Starting and ending the worker threads of the media code. A Node worker that is terminated
 * while it is still starting can take the whole process down (a crash, not an error), so a worker
 * is ended only once it is online: one that is given up on earlier is ended as soon as it is.
 */

import { Worker } from 'node:worker_threads';

/** The workers that are online. */
const online = new WeakSet<Worker>();

/** A worker running `file`, which {@link endWorker} knows the state of. */
export function startWorker(file: string | URL): Worker {
  const worker = new Worker(file);
  worker.once('online', () => online.add(worker));
  return worker;
}

/** Ends `worker`, when it is online (at once if it is), or has ended by itself; resolves when it is gone. */
export function endWorker(worker: Worker): Promise<unknown> {
  return new Promise((resolve) => {
    worker.once('exit', resolve);
    // A worker that fails while starting ends by itself; the error is nobody's business now.
    worker.on('error', () => {});
    if (online.has(worker)) {
      void worker.terminate().then(resolve, resolve);
    } else {
      worker.once('online', () => void worker.terminate().then(resolve, resolve));
    }
  });
}
