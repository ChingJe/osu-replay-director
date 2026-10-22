// Waiting for the page to settle before measuring or photographing it, instead of sleeping for
// a guessed time: a slow machine needs longer, a fast one should not wait at all.
import type { Page } from 'playwright';

/**
 * Waits until every finite animation of the page (CSS animations and transitions, Web
 * Animations) has finished and the boxes of `selectors` are the same over two frames, and
 * then a frame has drawn. Infinite animations (such as a loading indicator) are not waited
 * for. Fails after `timeout` milliseconds, or when an element is missing.
 */
export async function waitForStableLayout(
  page: Page,
  selectors: readonly string[],
  timeout = 10_000,
): Promise<void> {
  const deadline = Date.now() + timeout;
  let last = '';
  for (;;) {
    const remaining = deadline - Date.now();
    const result = await page.evaluate(
      async ({ list, budget }) => {
        const timeLeft = new Promise<'timeout'>((resolve) =>
          setTimeout(() => resolve('timeout'), budget),
        );
        const finite = document
          .getAnimations()
          .filter(
            (animation) =>
              animation.playState === 'running' &&
              Number.isFinite(Number(animation.effect?.getComputedTiming().endTime)),
          );
        const finished = Promise.all(finite.map((animation) => animation.finished.catch(() => {})));
        if ((await Promise.race([finished, timeLeft])) === 'timeout') {
          return { stable: false, boxes: `${finite.length} animations still running` };
        }
        const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        const boxes = () =>
          JSON.stringify(
            list.map((selector) => {
              const element = document.querySelector(selector);
              return element ? element.getBoundingClientRect().toJSON() : `missing ${selector}`;
            }),
          );
        await frame();
        const first = boxes();
        await frame();
        const second = boxes();
        await frame();
        const third = boxes();
        const running = document
          .getAnimations()
          .some(
            (animation) =>
              animation.playState === 'running' &&
              Number.isFinite(Number(animation.effect?.getComputedTiming().endTime)),
          );
        return {
          stable: first === second && second === third && !running && !first.includes('missing'),
          boxes: third,
        };
      },
      { list: selectors, budget: Math.max(0, remaining) },
    );
    if (result.stable) return;
    last = result.boxes;
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for a stable layout of ${selectors.join(', ')}: ${last}`);
    }
  }
}
