// Waiting for the page to settle before measuring or photographing it, instead of sleeping for
// a guessed time: a slow machine needs longer, a fast one should not wait at all.
// This file is exempt from the wait lint (`npm run lint:waits`): the deadline of its wait is a timer
// that no condition of the page can replace.
import type { Locator, Page } from 'playwright';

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
  const deadline = performance.now() + timeout;
  const fail = (why: string): never => {
    throw new Error(`Timed out waiting for a stable layout of ${selectors.join(', ')}: ${why}`);
  };
  for (;;) {
    const remaining = deadline - performance.now();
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
    if (result.kind === 'timeout' || performance.now() > deadline) fail(result.detail);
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

/** A box, as Playwright reports it. */
export type Box = { x: number; y: number; width: number; height: number };

/**
 * The box of `target` once it has stayed put over two frames, without scrolling to it. This is
 * the read for a node that spans the whole timeline (a lane, the ruler, the scroll area): scrolling
 * such a node into view moves the timeline sideways. A timeline node is drawn again after an edit
 * or an undo, a moment after the saved state shows it, so a box read at once can be null or the
 * old one; this reads again until the node is there and still. Fails after `timeout` milliseconds.
 */
export async function stillBox(target: Locator, timeout = 10_000): Promise<Box> {
  return readStill(target, false, timeout);
}

/**
 * The box of `target` once it is in view and has stayed put over two frames. A scroll can find
 * the node gone after a redraw, so this reads again until the node is there and still. For a node
 * that spans the whole timeline use `stillBox`. Fails after `timeout` milliseconds.
 */
export async function settledBox(target: Locator, timeout = 10_000): Promise<Box> {
  return readStill(target, true, timeout);
}

async function readStill(target: Locator, scroll: boolean, timeout: number): Promise<Box> {
  const deadline = performance.now() + timeout;
  for (;;) {
    try {
      if (scroll) await target.scrollIntoViewIfNeeded({ timeout: 2000 });
      const first = await target.boundingBox();
      await nextFrames(target.page(), 2);
      const second = await target.boundingBox();
      if (first !== null && second !== null && JSON.stringify(first) === JSON.stringify(second)) {
        return second;
      }
    } catch (error) {
      // Only a node that is not there (yet, or any more) is waited for.
      const text = error instanceof Error ? error.message : String(error);
      if (!/not attached|Timeout/.test(text)) throw error;
    }
    if (performance.now() > deadline)
      throw new Error(`${target} never settled within ${timeout} ms`);
  }
}
