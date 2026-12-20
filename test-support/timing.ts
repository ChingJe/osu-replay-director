// Waiting in unit tests. A fixed sleep is a guess that a busy machine can prove wrong, so tests
// never sleep to "give something time": they wait for the thing itself with `until` (or
// `untilTurns` when the timers are faked), let the event loop turn with `nextTurn`, and use
// `quietFor` only for a stretch of time in which nothing may happen. `npm run lint` rejects a raw
// `sleep` or a `setTimeout` promise in a test.

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Waits `ms` milliseconds of real time during which something must NOT happen (a request that
 * must not go out, a state that must not change). Use it only for such a check, and assert
 * afterwards that nothing happened: a longer time only makes the check stricter, never the test
 * flakier. Never use it to wait for something that must happen: wait for that with `until`.
 */
export const quietFor = sleep;

/**
 * Lets the event loop turn once, so that promise callbacks already queued have run. For code
 * whose asynchronous steps are all microtasks, this is a wait for them, not for a duration; when
 * a step needs a timer or the file system, wait for its result with `until` instead.
 */
export const nextTurn = (): Promise<void> => sleep(0);

/**
 * Whether `promise` settles (either way) within `ms` milliseconds of real time: a deadline on
 * something that should end by itself, or, when the answer is expected to be `false`, a check
 * that it stays pending.
 */
export async function settlesWithin(promise: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  const ended = promise.then(
    () => true,
    () => true,
  );
  try {
    return await Promise.race([ended, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

export interface UntilOptions {
  /** Gives up after this many milliseconds (default 10 s, far more than a quiet machine needs). */
  timeoutMs?: number;
  /** Looks again after this many milliseconds (default 10). */
  intervalMs?: number;
  /** What is waited for, named in the error when it never happens. */
  what?: string;
}

/** Looks at `condition` again and again until it holds; throws when `timeoutMs` pass first. */
export async function until(
  condition: () => boolean | Promise<boolean>,
  { timeoutMs = 10_000, intervalMs = 10, what }: UntilOptions = {},
): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (!(await condition())) {
    if (performance.now() > deadline) {
      throw new Error(`${what ?? 'The condition'} never came true within ${timeoutMs} ms.`);
    }
    await sleep(intervalMs);
  }
}

/**
 * Lets the event loop turn (`setImmediate`) until `condition` holds; throws after `turns` turns.
 * For tests whose `setTimeout` is faked, where `until` would wait for ever.
 */
export async function untilTurns(
  condition: () => boolean,
  { turns = 10_000, what }: { turns?: number; what?: string } = {},
): Promise<void> {
  // Not typed as Node's, so that the web package (which has the DOM's types) can use this too.
  const { setImmediate } = globalThis as unknown as { setImmediate(callback: () => void): void };
  for (let turn = 0; turn < turns && !condition(); turn++) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  if (!condition())
    throw new Error(`${what ?? 'The condition'} never came true within ${turns} turns.`);
}
