// Waiting in end-to-end tests. A fixed time is a guess that a busy machine can prove wrong, so
// a test waits for the thing itself: Playwright's own waiting (`expect(...)`, `expect.poll`,
// `waitForFunction`, `waitFor`), `untilValue` for what is not on the page, or
// `waitForStableLayout` before a screenshot. Real time passes only where the time is the point
// of the test, and then through one of the helpers below, which name why. `npm run lint:waits`
// rejects `waitForTimeout`, `sleep` and a promise that a `setTimeout` resolves anywhere else in
// `e2e/`.

import { quietFor } from '../test-support/timing.ts';

const wait = quietFor;

/**
 * A stretch of real time in which something must NOT happen (a request that must not go out, a
 * state that must not change, a dialog that must not open). Assert afterwards that nothing did:
 * a longer time only makes the check stricter, never the test flakier. It is the same helper as
 * the unit tests' (`test-support/timing.ts`), with the same meaning.
 */
export { quietFor };

/**
 * Real time of media playing: the sound's clock, the frames and the audio output run with the
 * wall clock, and nothing observable says that "enough" of it has played.
 */
export const playFor = wait;

/**
 * Real time that has to pass because the test measures with it: a clock that is compared with
 * the wall clock, a window that stays hidden for longer than a clock was held back, a file
 * time that must differ.
 */
export const letTimePass = wait;

/**
 * A deliberate gap between inputs whose spacing is the point: two presses that must not make a
 * double press, a key after which the app needs its turn, a drag that moves slowly, a burst
 * of changes inside or outside a settling time.
 */
export const spacedBy = wait;

/** The cadence of a sampler that reads something again and again while a test runs. */
export const sampleEvery = wait;

/**
 * The calendar time in milliseconds (as `Date.now()` counts it), for a date a test writes (a file's age, a stored creation
 * time). Not for a span of time: that is `performance.now()`, which a correction of the system
 * clock cannot move (`npm run lint:waits` rejects `Date.now()` in `e2e/` and `test-support/`).
 * Counted from the start of the process, so it can be minutes off late in a long run on a machine
 * whose clock is corrected all the time (WSL). For an age of seconds, start from the time the
 * file system gave a file just written.
 */
export const calendarNow = (): number => Math.round(performance.timeOrigin + performance.now());

/** How `untilValue` waits: the app on a busy machine may need much longer than on a quiet one. */
export interface UntilValueOptions {
  /** Gives up after this many milliseconds (default 20 s). */
  timeoutMs?: number;
  /** Looks again after this many milliseconds (default 50). */
  intervalMs?: number;
}

/**
 * Reads with `read` again and again until `check` accepts what it answers, and answers that
 * value. Fails with the last value read when `timeoutMs` pass first. Use it to wait for the app
 * to have done something (saved a file, redrawn) instead of sleeping for a guessed time. (The
 * unit tests' `until` in `test-support/timing.ts` waits for a condition and answers nothing.)
 */
export async function untilValue<T>(
  read: () => Promise<T>,
  check: (value: T) => boolean,
  { timeoutMs = 20_000, intervalMs = 50 }: UntilValueOptions = {},
): Promise<T> {
  const deadline = performance.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (check(value)) return value;
    if (performance.now() > deadline)
      throw new Error(`Never matched within ${timeoutMs} ms: ${JSON.stringify(value)}`);
    await wait(intervalMs);
  }
}
