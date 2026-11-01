// Helpers of the end-to-end tests of the studio's timeline: the time line the page keeps for the
// play, the video times of the lanes in pixels, and a drag with the mouse.
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';

/** The time line the page keeps for the play (its storage), as the studio last saved it. */
export async function savedTimeline(page: Page): Promise<EditTimeline> {
  return page.evaluate(() => {
    const stored = JSON.parse(localStorage.getItem('ord.projects') ?? '{}') as {
      projects: [string, { timeline: never }][];
    };
    return stored.projects.at(-1)![1].timeline;
  });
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

/** The x (page pixels) of video time `ms` on the lanes, and the lanes' px per ms. */
export async function xOfTime(page: Page, ms: number): Promise<number> {
  const ruler = (await page.locator('[data-lane="ruler"]').boundingBox())!;
  const px = Number(await page.getAttribute('[data-px-per-ms]', 'data-px-per-ms'));
  return ruler.x + ms * px;
}

/** Drags from (`fromX`, `fromY`) to `toX` on the same height, in small steps. */
export async function dragTo(page: Page, fromX: number, fromY: number, toX: number): Promise<void> {
  await page.mouse.move(fromX, fromY);
  await page.mouse.down();
  await page.mouse.move(toX, fromY, { steps: 8 });
  await page.mouse.up();
}
