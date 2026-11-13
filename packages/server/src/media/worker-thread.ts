/**
 * Starting and ending the worker threads of the media code. A Node worker that is terminated
 * while it is still starting can take the whole process down (a crash, not an error): its module
 * loader is then in the middle of reading files, and what it had open is closed from the wrong
 * thread (the warning "Closing a FileHandle object on garbage collection" comes first, a
 * segmentation fault sometimes after). The `online` event is too early to tell it is safe, as
 * that is fired before the worker's script is loaded. So a worker says when its script has
 * been loaded (`announceReady`, the last line of the script), and one is ended only after that:
 * one that is given up on earlier is ended as soon as it is ready. A worker that is not ready in
 * time (it cannot be, unless its script is stuck) is ended all the same, so that closing the
 * application never waits for it for ever.
 */

import { Worker, parentPort } from 'node:worker_threads';

/** What a worker posts to its parent once its script is loaded; the parent never passes it on. */
const READY = { workerReady: true } as const;

function isReady(message: unknown): boolean {
  return message !== null && typeof message === 'object' && 'workerReady' in message;
}

/** The workers whose script is loaded. */
const ready = new WeakSet<Worker>();

/** The longest a worker that is given up on is waited for until it is ready, ms. */
const READY_WAIT_MS = 10_000;

/** The longest {@link endWorker} waits for a worker to be gone once it has told it to end, ms. */
const TERMINATE_WAIT_MS = 3000;

/** The workers that have ended. */
const gone = new WeakSet<Worker>();

/** Called by a worker script as its last line, when it is loaded and listening for requests. */
export function announceReady(): void {
  parentPort?.postMessage(READY);
}

/** A worker running `file`, which {@link endWorker} knows the state of. */
export function startWorker(file: string | URL): Worker {
  const worker = new Worker(file);
  worker.on('message', (message: unknown) => {
    if (isReady(message)) ready.add(worker);
  });
  worker.once('exit', () => gone.add(worker));
  return worker;
}

/** How long {@link endWorker} waits; the defaults are for the application, tests shorten them. */
export interface EndWaits {
  /** The longest to wait for a worker to be ready before ending it all the same, ms. */
  readyMs?: number;
  /** The longest to wait for `terminate()`, ms: it does not return while the thread is stuck in a disk read. */
  terminateMs?: number;
}

/**
 * Ends `worker`, once its script is loaded (at once if it is), or it has ended by itself, or
 * `readyMs` have passed. Resolves when it is gone, or `terminateMs` after it was told to end: a
 * thread that is stuck in a read that never returns (a drive that does not answer) cannot be
 * ended, and closing the application must not wait for it; it dies with the process.
 */
export function endWorker(worker: Worker, waits: EndWaits = {}): Promise<unknown> {
  const { readyMs = READY_WAIT_MS, terminateMs = TERMINATE_WAIT_MS } = waits;
  return new Promise((resolve) => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const onMessage = (message: unknown) => {
      if (isReady(message)) stop();
    };
    const settle = () => {
      for (const timer of timers) clearTimeout(timer);
      worker.off('exit', settle);
      worker.off('message', onMessage);
      resolve(undefined);
    };
    let stopped = false;
    function stop(): void {
      if (stopped) return;
      stopped = true;
      for (const timer of timers) clearTimeout(timer);
      worker.off('message', onMessage);
      const give = setTimeout(settle, terminateMs);
      give.unref();
      timers.push(give);
      void worker.terminate().then(settle, settle);
    }
    // A worker that fails while starting ends by itself; the error is nobody's business now.
    worker.on('error', () => {});
    if (gone.has(worker)) {
      resolve(undefined);
      return;
    }
    worker.once('exit', settle);
    if (ready.has(worker)) {
      stop();
      return;
    }
    const patience = setTimeout(stop, readyMs);
    patience.unref();
    timers.push(patience);
    worker.on('message', onMessage);
  });
}
