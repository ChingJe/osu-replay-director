/**
 * Something that is not there yet when the first window is: the main window is shown while the
 * services (the library and the rest, see `createAppServices`) are still being built, so what the
 * page asks of them has to wait. A gate holds the thing once it is ready and lets callers wait
 * for it, for a limited time, so that a start that never finishes shows as an answer saying what
 * is being waited for instead of a page that waits forever.
 */

/** Thrown to a waiter whose time ran out. */
export class StartupTimeoutError extends Error {
  constructor(what: string, timeoutMs: number) {
    super(`${what} did not finish starting within ${Math.round(timeoutMs / 1000)} seconds.`);
    this.name = 'StartupTimeoutError';
  }
}

/** Resolves with `work`'s result, or rejects with a {@link StartupTimeoutError} naming `what` when it takes longer than `limitMs`. */
export async function withinLimit<T>(work: Promise<T>, what: string, limitMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new StartupTimeoutError(what, limitMs)), limitMs);
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

export interface StartupGate<T> {
  /** The thing, once it is ready; undefined before. */
  current(): T | undefined;
  /** Makes `value` ready; the waiters go on. Only the first call counts. */
  open(value: T): void;
  /** Resolves with the thing when it is ready; rejects with a {@link StartupTimeoutError} after the gate's time. */
  wait(): Promise<T>;
}

/** A gate whose waiters give up after `timeoutMs`; `what` names the thing in their error. */
export function createStartupGate<T>(what: string, timeoutMs: number): StartupGate<T> {
  let value: { readonly ready: T } | null = null;
  const waiting = new Set<(ready: T) => void>();
  return {
    current: () => value?.ready,
    open(ready) {
      if (value !== null) return;
      value = { ready };
      for (const resolve of waiting) resolve(ready);
      waiting.clear();
    },
    wait() {
      if (value !== null) return Promise.resolve(value.ready);
      return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
          waiting.delete(done);
          reject(new StartupTimeoutError(what, timeoutMs));
        }, timeoutMs);
        const done = (ready: T): void => {
          clearTimeout(timer);
          resolve(ready);
        };
        waiting.add(done);
      });
    },
  };
}
