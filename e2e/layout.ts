// Waiting for the page to settle before measuring or photographing it, instead of sleeping for
// a guessed time: a slow machine needs longer, a fast one should not wait at all.
import type { Page } from 'playwright';

/**
 * Waits until every finite animation of the page (CSS animations and transitions, Web
 * Animations) has finished and the boxes of `selectors` are the same over two frames, and
 * then a frame has drawn. Infinite animations (such as a loading indicator) are not waited
 * for. Fails at once when an element is missing, and after `timeout` milliseconds when the
 * page does not settle (or stops drawing frames).
 */
export async function waitForStableLayout(
  page: Page,
  selectors: readonly string[],
  timeout = 10_000,
): Promise<void> {
  const deadline = Date.now() + timeout;
  const fail = (why: string): never => {
    throw new Error(`Timed out waiting for a stable layout of ${selectors.join(', ')}: ${why}`);
  };
  for (;;) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) fail('no time left');
    const result = await page.evaluate(
      async ({ list, budget }) => {
        const timeLeft = new Promise<'timeout'>((resolve) =>
          setTimeout(() => resolve('timeout'), budget),
        );
        const missing = list.filter((selector) => !document.querySelector(selector));
        if (missing.length > 0) return { kind: 'missing' as const, detail: missing.join(', ') };
        const isFiniteRunning = (animation: Animation): boolean =>
          animation.playState === 'running' &&
          Number.isFinite(Number(animation.effect?.getComputedTiming().endTime));
        const finite = document.getAnimations().filter(isFiniteRunning);
        const finished = Promise.all(finite.map((animation) => animation.finished.catch(() => {})));
        if ((await Promise.race([finished, timeLeft])) === 'timeout') {
          return { kind: 'timeout' as const, detail: `${finite.length} animations still running` };
        }
        const frame = () =>
          Promise.race([
            new Promise<'frame'>((resolve) => requestAnimationFrame(() => resolve('frame'))),
            timeLeft,
          ]);
        const boxes = () =>
          JSON.stringify(
            list.map((selector) => document.querySelector(selector)?.getBoundingClientRect()),
          );
        const samples: string[] = [];
        for (let i = 0; i < 3; i++) {
          if ((await frame()) === 'timeout') {
            return { kind: 'timeout' as const, detail: 'no frame was drawn' };
          }
          samples.push(boxes());
        }
        const stable =
          samples[0] === samples[1] &&
          samples[1] === samples[2] &&
          !document.getAnimations().some(isFiniteRunning);
        return { kind: stable ? ('stable' as const) : ('moving' as const), detail: samples[2]! };
      },
      { list: selectors, budget: Math.max(0, remaining) },
    );
    if (result.kind === 'stable') return;
    if (result.kind === 'missing') {
      throw new Error(`No element for ${result.detail} while waiting for a stable layout`);
    }
    if (result.kind === 'timeout' || Date.now() > deadline) fail(result.detail);
  }
}

/** Waits for `count` frames of the page to be drawn (the page reacts to an input on the next one). */
export function nextFrames(page: Page, count = 2): Promise<void> {
  return page.evaluate(async (frames) => {
    for (let i = 0; i < frames; i++) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  }, count);
}
