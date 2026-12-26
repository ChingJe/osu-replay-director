// Helpers of the end-to-end tests of the studio's timeline: the time line the page keeps for the
// play, the video times of the lanes in pixels, and a drag with the mouse.
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { waitForInspector } from './inspector.ts';
import { savedProject, savedProjectWhen } from './saved.ts';
import { stillBox } from './layout.ts';
import type { Box } from './layout.ts';

/** The time line the page keeps for the play (its project file), as the studio last saved it. */
export async function savedTimeline(page: Page): Promise<EditTimeline> {
  return (await savedProject(page)).project.timeline;
}

/** Waits until the saved time line satisfies `check`, and returns it. */
export async function savedWhen(
  page: Page,
  check: (timeline: EditTimeline) => boolean,
): Promise<EditTimeline> {
  return (await savedProjectWhen(page, (saved) => check(saved.project.timeline))).project.timeline;
}

/**
 * The ruler lane's box, read once the lane is laid out and still: the time line is drawn again
 * after an edit, and a box read during that is null or the old one.
 */
export async function rulerBox(page: Page): Promise<Box> {
  return stillBox(page.locator('[data-lane="ruler"]'));
}

/** The x (page pixels) of video time `ms` on the lanes, and the lanes' px per ms. */
export async function xOfTime(page: Page, ms: number): Promise<number> {
  const ruler = await rulerBox(page);
  const px = Number(await page.getAttribute('[data-px-per-ms]', 'data-px-per-ms'));
  return ruler.x + ms * px;
}

/**
 * Selects the clip `selector` with a click, then puts the playhead 40% of the way into it with a
 * click on the ruler above it: a click on a clip only selects it, and the monitor shows what is
 * under the playhead.
 */
export async function selectClipAndShow(page: Page, selector: string): Promise<void> {
  await page.click(selector);
  await waitForInspector(page);
  const clip = await stillBox(page.locator(selector).first());
  const ruler = await rulerBox(page);
  await page.mouse.click(clip.x + clip.width * 0.4, ruler.y + ruler.height / 2);
}

/** Puts the playhead at video time `ms` (a click on the ruler). */
export async function seekTo(page: Page, ms: number): Promise<void> {
  await page.locator('[data-lane="ruler"]').waitFor({ state: 'visible' });
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  const ruler = await rulerBox(page);
  await page.mouse.click(await xOfTime(page, ms), ruler.y + ruler.height / 2);
}

/** Puts the playhead at video time `ms` and presses `key` (I or O) to mark it. */
export async function markAt(page: Page, ms: number, key: 'KeyI' | 'KeyO'): Promise<void> {
  await seekTo(page, ms);
  await page.locator('[data-studio="timeline"]').focus();
  await page.keyboard.press(key);
}

/**
 * Drags from (`fromX`, `fromY`) to `toX` on the same height, in `steps` moves (8 by default; 1 is
 * a single jump, which leaves no places in between that the drag could stop at).
 */
export async function dragTo(
  page: Page,
  fromX: number,
  fromY: number,
  toX: number,
  steps = 8,
): Promise<void> {
  // A press that follows another at the same place would be a double press (see `pressesApart`).
  await pressesApart(page);
  await page.mouse.move(fromX, fromY);
  await page.mouse.down();
  await page.mouse.move(toX, fromY, { steps });
  await page.mouse.up();
}

/** Ends the timeline's window for a double press: the next press is one of its own. */
export async function pressesApart(page: Page): Promise<void> {
  await page.evaluate(() => window.__ordTestEndDoublePress!());
}
