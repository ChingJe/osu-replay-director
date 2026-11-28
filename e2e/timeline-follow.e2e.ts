// End-to-end check of the timeline's playhead: it is drawn over the lanes only (never over the head
// column, and not at all while out of the part shown), it follows playback by turning a page, a jump
// to a time out of view brings it in, and scrolling by hand pauses the following until the next jump
// or the next start of playback. Screenshots go to test-results/e2e.
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { stillBox, waitForStableLayout } from './layout.ts';
import { openAutoStudio } from './studio-elements.ts';
import { rulerBox } from './timeline-parts.ts';
import { saveShot } from './shots.ts';
import { quietFor } from './timing.ts';

let launched: LaunchedApp;
let page: Page;

const scroller = '[data-studio="timeline-scroll"]';
const playhead = '[data-studio="playhead"]';

/** The scroll position of the lanes, px. */
const scrollLeft = (): Promise<number> =>
  page.evaluate((selector) => document.querySelector<HTMLElement>(selector)!.scrollLeft, scroller);

/** How long the lanes are watched for a scroll that must not happen (a longer time is only safer). */
const QUIET_MS = 300;

/** Scrolls the lanes the way a wheel does (the page cannot tell it from the user's). */
const scrollTo = (left: number): Promise<void> =>
  page.evaluate(
    ({ selector, to }) => {
      document.querySelector<HTMLElement>(selector)!.scrollLeft = to;
    },
    { selector: scroller, to: left },
  );

/** The playhead's box when it is drawn; null when it is hidden. */
const playheadBox = async () =>
  (await page.locator(playhead).isVisible()) ? await page.locator(playhead).boundingBox() : null;

/** The right edge of the head column, page px. */
const headEdge = async (): Promise<number> => {
  const head = await stillBox(page.locator('.tl-head--ruler').first());
  return head.x + head.width;
};

/** Plays the video from its start with P until its time passes `ms`, then pauses it with Esc. */
async function playPast(ms: number): Promise<void> {
  await playFrom();
  await page.waitForFunction((to) => window.__ordTestPreview!.snapshot().time > to, ms);
  await pause();
}

async function playFrom(): Promise<void> {
  await page.keyboard.press('KeyP');
  await page.waitForFunction(() => window.__ordTestPreview?.snapshot().playing === true);
}

async function pause(): Promise<void> {
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__ordTestPreview?.snapshot().playing === false);
}

/** The video time that is a little past the right edge of the lanes when they are scrolled to the start, ms. */
const pastFirstScreen = (): Promise<number> =>
  page.evaluate((selector) => {
    const view = document.querySelector<HTMLElement>(selector)!;
    const px = Number(document.querySelector<HTMLElement>('[data-px-per-ms]')!.dataset.pxPerMs);
    return (view.clientWidth - 232) / px + 600;
  }, scroller);

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForSelector('[data-lane="ruler"]', { state: 'visible' });
  // Zoomed in, so that the lanes are several screens wide.
  for (let i = 0; i < 8; i++) await page.click('[data-studio="zoom-in"]');
  await scrollTo(0);
});

afterAll(async () => {
  await launched?.close();
});

describe('the playhead on the timeline', () => {
  it('has lanes several screens wide', async () => {
    const info = await page.evaluate((selector) => {
      const element = document.querySelector<HTMLElement>(selector)!;
      const grid = document.querySelector<HTMLElement>('[data-px-per-ms]')!;
      return {
        px: Number(grid.dataset.pxPerMs),
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
      };
    }, scroller);
    console.log(JSON.stringify(info));
    expect(info.scrollWidth).toBeGreaterThan(2 * info.clientWidth);
  });

  it('is drawn in the lanes only, and not at all where the lanes have scrolled it away', async () => {
    const ruler = await rulerBox(page);
    await page.mouse.click(ruler.x + 60, ruler.y + ruler.height / 2);
    await expect.poll(playheadBox).not.toBeNull();
    const at = (await playheadBox())!.x + 1;
    // Scrolled until it is a few pixels under the head column: not drawn, instead of over the names.
    await scrollTo(at - (await headEdge()) + 20);
    await expect.poll(playheadBox).toBeNull();
    // Scrolled until it is just right of the head column.
    await scrollTo(at - (await headEdge()) - 10);
    await expect.poll(playheadBox).not.toBeNull();
    const near = (await playheadBox())!;
    expect(near.x + near.width).toBeGreaterThanOrEqual(await headEdge());
    await waitForStableLayout(page, ['[data-studio="timeline"]']);
    await saveShot(page, 'timeline-playhead-left-edge');
    await scrollTo(0);
  });

  it('turns a page while the video plays, and a jump out of view brings it in', async () => {
    await scrollTo(0);
    await playPast(await pastFirstScreen());
    // It went past the first screen: the lanes turned to follow it, and it is still in view.
    expect(await scrollLeft()).toBeGreaterThan(300);
    const box = (await playheadBox())!;
    expect(box.x).toBeGreaterThanOrEqual(await headEdge());
    // Scrolled back by hand with the playhead out of view: the next frame step is a jump.
    await scrollTo(0);
    await expect.poll(playheadBox).toBeNull();
    await page.keyboard.press('ArrowRight');
    await expect.poll(scrollLeft).toBeGreaterThan(300);
    await expect.poll(playheadBox).not.toBeNull();
  });

  it('stops following after a scroll by hand until the next start of playback', async () => {
    const past = await pastFirstScreen();
    await scrollTo(0);
    await playFrom();
    // Scrolled by hand (the wheel) while it plays: it plays on out of view and the lanes stay.
    const lanes = await stillBox(page.locator(scroller));
    await page.mouse.move(lanes.x + lanes.width / 2, lanes.y + lanes.height / 2);
    await page.mouse.wheel(40, 0);
    await expect.poll(scrollLeft).toBeGreaterThan(0);
    // Nothing may move the lanes now, however long the playhead runs: a quiet time is the test.
    await quietFor(QUIET_MS);
    const held = await scrollLeft();
    await page.waitForFunction((to) => window.__ordTestPreview!.snapshot().time > to, past);
    await quietFor(QUIET_MS);
    await pause();
    expect(await scrollLeft()).toBe(held);
    expect(await playheadBox()).toBeNull();
    // The next start follows again.
    await playPast(past);
    expect(await scrollLeft()).toBeGreaterThan(held);
    expect(await playheadBox()).not.toBeNull();
  });

  it('keeps following when the timeline is zoomed during playback', async () => {
    await scrollTo(0);
    await playFrom();
    // Zoom in twice while it plays: the zoom scrolls the lanes too, which is not a scroll by hand.
    await page.click('[data-studio="zoom-in"]');
    await page.click('[data-studio="zoom-in"]');
    await waitForStableLayout(page, [scroller]);
    await page.waitForFunction(
      (to) => window.__ordTestPreview!.snapshot().time > to,
      await pastFirstScreen(),
    );
    await pause();
    expect(await scrollLeft()).toBeGreaterThan(0);
    expect(await playheadBox()).not.toBeNull();
  });
});
