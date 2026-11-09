// Waiting in unit tests. A fixed sleep is a guess that a busy machine can prove wrong; wait for
// the thing itself with `until` (or `untilTurns` when the timers are faked) and keep `sleep` for
// a quiet time in which nothing may happen.

/** Waits `ms` milliseconds of real time. */
export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export interface UntilOptions {
  /** Gives up after this many milliseconds (default 10 s, far more than a quiet machine needs). */
  timeoutMs?: number;
  /** Looks again after this many milliseconds (default 10). */
  intervalMs?: number;
}

/** Looks at `condition` again and again until it holds; throws when `timeoutMs` pass first. */
export async function until(
  condition: () => boolean | Promise<boolean>,
  { timeoutMs = 10_000, intervalMs = 10 }: UntilOptions = {},
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error(`Never came true within ${timeoutMs} ms.`);
    await sleep(intervalMs);
  }
}

/**
 * Lets the event loop turn (`setImmediate`) until `condition` holds; throws after `turns` turns.
 * For tests whose `setTimeout` is faked, where `until` would wait for ever.
 */
export async function untilTurns(condition: () => boolean, turns = 10_000): Promise<void> {
  // Not typed as Node's, so that the web package (which has the DOM's types) can use this too.
  const { setImmediate } = globalThis as unknown as { setImmediate(callback: () => void): void };
  for (let turn = 0; turn < turns && !condition(); turn++) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  if (!condition()) throw new Error(`Never came true within ${turns} turns.`);
}
