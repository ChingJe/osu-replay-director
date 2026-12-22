// End-to-end check of the studio's navigation keys on a synthetic map played by Auto: the arrows
// step a frame (five with Shift) wherever the keyboard is, never the player's jump of a second;
// Home and End go to the ends of the video, the up and down arrows to the previous and next edit
// point, and Ctrl+A selects every clip.
import { clipEnd } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { openAutoStudio } from './studio-elements.ts';
import { savedTimeline } from './timeline-parts.ts';
import { untilValue } from './timing.ts';

let launched: LaunchedApp;
let page: Page;

const FRAME = 1000 / 60;

/** The video time the preview shows, ms. */
const time = (): Promise<number> => page.evaluate(() => window.__ordTestPreview!.time());

/** Waits until the preview's time is within a millisecond of `ms`. */
const timeIs = (ms: number) => expect.poll(time, { timeout: 10_000 }).toBeCloseTo(ms, -0.5);

/** The start and end of every clip on the unlocked, visible tracks, ascending. */
function editPoints(timeline: EditTimeline): number[] {
  const points = new Set<number>();
  for (const track of [...timeline.video, ...timeline.audio]) {
    if (track.locked || (track.kind === 'video' && track.disabled)) continue;
    for (const clip of track.clips) {
      points.add(clip.start);
      points.add(clipEnd(clip, timeline.clockRate));
    }
  }
  return [...points].sort((a, b) => a - b);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 1300 });
});

afterAll(async () => {
  await launched?.close();
});

describe('the arrows in the studio', () => {
  it('step a frame, and five with Shift, with the keyboard outside the timeline', async () => {
    await page.keyboard.press('Home');
    await timeIs(0);
    // The inspector's empty corner: neither the timeline nor the monitor has the keyboard.
    await page.locator('[data-studio="inspector"]').click({ position: { x: 4, y: 4 } });
    await page.keyboard.press('ArrowRight');
    await timeIs(FRAME);
    await page.keyboard.press('Shift+ArrowRight');
    await timeIs(6 * FRAME);
    await page.keyboard.press('ArrowLeft');
    await timeIs(5 * FRAME);
    await page.keyboard.press('Shift+ArrowLeft');
    await timeIs(0);
  });

  const cursorSize = () => page.locator('[data-setting-slider="clip-cursor-size"]');
  const size = async (): Promise<number> => Number(await cursorSize().inputValue());

  it('stay with a slider reached by the keyboard', async () => {
    await page.locator('[data-clip="playfield-1"]').first().click();
    const slider = cursorSize();
    const from = await time();
    await untilValue(
      async () => {
        await slider.focus();
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.press('Tab');
        return slider.evaluate((input) => input.matches(':focus-visible'));
      },
      (reached) => reached,
    );
    await page.keyboard.press('ArrowRight');
    // The panel was drawn again for the first step: the slider drawn in its place takes the second.
    await page.keyboard.press('ArrowRight');
    await expect.poll(size).toBeCloseTo(1.1);
    await timeIs(from);
  });

  it('step frames after a slider is dragged with the mouse', async () => {
    await page.locator('[data-studio="inspector"]').click({ position: { x: 4, y: 4 } });
    const slider = cursorSize();
    const from = await time();
    await slider.scrollIntoViewIfNeeded();
    const box = (await slider.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.5, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.8, y, { steps: 4 });
    await page.mouse.up();
    await expect.poll(size).toBeGreaterThan(1.4);
    const dragged = await size();
    // The slider keeps the focus until the panel is drawn again, a moment after the release.
    await untilValue(
      () => cursorSize().evaluate((input) => document.activeElement === input),
      (focused) => !focused,
    );
    await page.keyboard.press('ArrowRight');
    await timeIs(from + FRAME);
    expect(await size()).toBe(dragged);
  });
});

describe('the edit keys', () => {
  it('go to the start and the end of the video', async () => {
    const timeline = await savedTimeline(page);
    const points = editPoints(timeline);
    await page.locator('[data-studio="timeline"]').focus();
    await page.keyboard.press('End');
    await expect.poll(time).toBeGreaterThan(1000);
    const end = await time();
    expect(points.some((at) => Math.abs(at - end) < 1)).toBe(true);
    await page.keyboard.press('Home');
    await timeIs(0);
  });

  it('go to the next and the previous edit point with the down and up arrows', async () => {
    const points = editPoints(await savedTimeline(page)).filter((at) => at > 0);
    expect(points.length).toBeGreaterThan(2);
    await page.locator('[data-studio="timeline"]').focus();
    await page.keyboard.press('ArrowDown');
    await timeIs(points[0]!);
    await page.keyboard.press('ArrowDown');
    await timeIs(points[1]!);
    await page.keyboard.press('ArrowUp');
    await timeIs(points[0]!);
    await page.keyboard.press('ArrowUp');
    await timeIs(0);
  });

  it('select every clip with Ctrl+A, and nothing with Ctrl+Shift+A', async () => {
    await page.locator('[data-studio="timeline"]').focus();
    await page.keyboard.press('Control+KeyA');
    await expect.poll(() => page.locator('.tl-clip[aria-selected="false"]').count()).toBe(0);
    expect(await page.locator('.tl-clip[aria-selected="true"]').count()).toBeGreaterThan(3);
    await page.keyboard.press('Control+Shift+KeyA');
    await expect.poll(() => page.locator('.tl-clip[aria-selected="true"]').count()).toBe(0);
  });
});
