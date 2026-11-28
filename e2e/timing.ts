// Waiting in end-to-end tests. A fixed time is a guess that a busy machine can prove wrong, so
// a test waits for the thing itself: Playwright's own waiting (`expect(...)`, `expect.poll`,
// `waitForFunction`, `waitFor`), `until` from `launch.ts` for what is not on the page, or
// `waitForStableLayout` before a screenshot. Real time passes only where the time is the point
// of the test, and then through one of the helpers below, which name why. `npm run lint:waits`
// rejects `waitForTimeout`, `sleep` and a promise that a `setTimeout` resolves anywhere else in
// `e2e/`.

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A stretch of real time in which something must NOT happen (a request that must not go out, a
 * state that must not change, a dialog that must not open). Assert afterwards that nothing did:
 * a longer time only makes the check stricter, never the test flakier. It is the same helper as
 * the unit tests' (`test-support/timing.ts`), with the same meaning.
 */
export { quietFor } from '../test-support/timing.ts';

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
