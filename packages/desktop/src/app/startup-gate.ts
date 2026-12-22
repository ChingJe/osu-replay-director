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

interface Countdown {
  leftMs: number;
  startedAt: number;
  timer?: NodeJS.Timeout | undefined;
  run: () => void;
}

/** Counts the time of a start, without the time a question to the person is open. */
export class StartupClock {
  readonly #countdowns = new Set<Countdown>();
  #stopped = false;

  after(ms: number, run: () => void): () => void {
    const countdown: Countdown = { leftMs: ms, startedAt: 0, run };
    this.#countdowns.add(countdown);
    if (!this.#stopped) this.#start(countdown);
    return () => {
      clearTimeout(countdown.timer);
      this.#countdowns.delete(countdown);
    };
  }

  async outside<T>(question: () => Promise<T>): Promise<T> {
    this.#stopped = true;
    for (const countdown of this.#countdowns) {
      clearTimeout(countdown.timer);
      countdown.leftMs -= performance.now() - countdown.startedAt;
    }
    try {
      return await question();
    } finally {
      this.#stopped = false;
      for (const countdown of this.#countdowns) this.#start(countdown);
    }
  }

  #start(countdown: Countdown): void {
    countdown.startedAt = performance.now();
    countdown.timer = setTimeout(() => {
      this.#countdowns.delete(countdown);
      countdown.run();
    }, countdown.leftMs);
  }
}

/** Resolves with `work`'s result, or rejects with a {@link StartupTimeoutError} naming `what` when it takes longer than `limitMs`. */
export async function withinLimit<T>(
  work: Promise<T>,
  what: string,
  limitMs: number,
  clock = new StartupClock(),
): Promise<T> {
  let stop = (): void => {};
  const limit = new Promise<never>((_resolve, reject) => {
    stop = clock.after(limitMs, () => reject(new StartupTimeoutError(what, limitMs)));
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    stop();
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
export function createStartupGate<T>(
  what: string,
  timeoutMs: number,
  clock = new StartupClock(),
): StartupGate<T> {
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
        const stop = clock.after(timeoutMs, () => {
          waiting.delete(done);
          reject(new StartupTimeoutError(what, timeoutMs));
        });
        const done = (ready: T): void => {
          stop();
          resolve(ready);
        };
        waiting.add(done);
      });
    },
  };
}
