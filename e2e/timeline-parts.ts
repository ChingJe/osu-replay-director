// Helpers of the end-to-end tests of the studio's timeline: the time line the page keeps for the
// play, the video times of the lanes in pixels, and a drag with the mouse.
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { savedProject } from './saved.ts';

/** The time line the page keeps for the play (its project file), as the studio last saved it. */
export async function savedTimeline(page: Page): Promise<EditTimeline> {
  return (await savedProject(page)).project.timeline;
}

/** Waits until the saved time line satisfies `check`, and returns it. */
export async function savedWhen(
  page: Page,
  check: (timeline: EditTimeline) => boolean,
): Promise<EditTimeline> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const timeline = await savedTimeline(page);
    if (check(timeline)) return timeline;
    if (Date.now() > deadline) throw new Error('The saved time line never matched');
    await page.waitForTimeout(50);
  }
}

/**
 * The ruler lane's box. The lane stays in the page through a redraw of the time line, but the
 * box is asked for again when a measurement meets a lane that is not laid out yet.
 */
export async function rulerBox(
  page: Page,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const lane = page.locator('[data-lane="ruler"]');
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await lane.waitFor({ state: 'visible' });
    const box = await lane.boundingBox();
    if (box !== null) return box;
    await page.waitForTimeout(50);
  }
  throw new Error('The ruler has no box');
}

/** The x (page pixels) of video time `ms` on the lanes, and the lanes' px per ms. */
export async function xOfTime(page: Page, ms: number): Promise<number> {
  const ruler = await rulerBox(page);
  const px = Number(await page.getAttribute('[data-px-per-ms]', 'data-px-per-ms'));
  return ruler.x + ms * px;
}

/** Puts the playhead at video time `ms` (a click on the ruler) and presses `key` (I or O) to mark it. */
export async function markAt(page: Page, ms: number, key: 'KeyI' | 'KeyO'): Promise<void> {
  await page.locator('[data-lane="ruler"]').waitFor({ state: 'visible' });
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  const ruler = await rulerBox(page);
  await page.mouse.click(await xOfTime(page, ms), ruler.y + ruler.height / 2);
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
  await page.mouse.move(fromX, fromY);
  await page.mouse.down();
  await page.mouse.move(toX, fromY, { steps });
  await page.mouse.up();
}
