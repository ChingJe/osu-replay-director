// End-to-end check of an Auto playback: a synthetic beatmap set is imported,
// played with Auto at double speed to the end, and the result is read from
// the test build's read-only hook (`window.__ordTest`). Screenshots of the
// circles, the slider and the spinner are taken by moving the playhead on
// the timeline.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { answerImportDialog, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import {
  SYNTHETIC_MAX_COMBO,
  SYNTHETIC_OBJECT_COUNT,
  SYNTHETIC_TIMES,
  clickTrackWav,
  syntheticOsuFile,
} from './synthetic-map.ts';

let launched: LaunchedApp;
let page: Page;

type Snapshot = NonNullable<ReturnType<NonNullable<Window['__ordTest']>['playback']>>;

function snapshot(): Promise<Snapshot | null> {
  return page.evaluate(() => window.__ordTest?.playback() ?? null);
}

/** Waits until the playback's state satisfies `done`, polling the hook. */
async function waitForPlayback(
  done: (state: Snapshot) => boolean,
  timeout = 60_000,
): Promise<Snapshot> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const state = await snapshot();
    if (state && done(state)) return state;
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for the playback: ${JSON.stringify(state)}`);
    }
    await page.waitForTimeout(100);
  }
}

/** Moves the playhead to `time` by clicking the timeline (the playback is paused). */
async function clickTimeline(time: number, range: Snapshot['range']): Promise<void> {
  const box = await page.locator('[data-player="timeline"]').boundingBox();
  if (!box) throw new Error('The timeline is not visible.');
  const fraction = (time - range.start) / (range.end - range.start);
  await page.mouse.click(box.x + box.width * fraction, box.y + box.height / 2);
  await waitForPlayback((state) => !state.playing && Math.abs(state.time - time) < 60);
  // Let a few frames draw the new time.
  await page.waitForTimeout(300);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1280, height: 720 });
});

afterAll(async () => {
  await launched?.close();
});

describe('Auto playback', () => {
  it('imports a synthetic beatmap set', async () => {
    const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Synthetic Song.osz');
    await mkdir(path.dirname(archive), { recursive: true });
    await writeFile(
      archive,
      makeZip([
        {
          name: 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu',
          data: syntheticOsuFile('click.wav'),
        },
        { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
      ]),
    );
    await answerImportDialog(launched.app, [archive]);
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.click('#import-button');
    await page.waitForSelector('#beatmap-sets[data-count="1"]');
    expect(await page.getAttribute('[data-difficulty]', 'aria-selected')).toBe('true');
  });

  it('plays it with Auto at double speed to the end, every object a 300', async () => {
    // Enter plays the selected difficulty from anywhere on the screen.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Enter');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback((state) => state.playing);
    // Key 6 is the fastest speed, 2x.
    await page.keyboard.press('Digit6');
    await waitForPlayback((state) => state.speed === 2);

    const end = await waitForPlayback((state) => !state.playing && state.time >= state.range.end);
    expect(end.status).toBe('completed');
    expect(end.objectCount).toBe(SYNTHETIC_OBJECT_COUNT);
    expect(end.judged).toBe(SYNTHETIC_OBJECT_COUNT);
    expect(end.counts).toEqual({
      count300: SYNTHETIC_OBJECT_COUNT,
      count100: 0,
      count50: 0,
      countMiss: 0,
    });
    expect(end.maxCombo).toBe(SYNTHETIC_MAX_COMBO);
    expect(end.combo).toBe(SYNTHETIC_MAX_COMBO);
    expect(end.accuracy).toBe(1);
  });

  it('shows the circles, the slider and the spinner where the playhead is moved', async () => {
    const { range } = (await snapshot())!;
    await mkdir(screenshotDir, { recursive: true });
    for (const [name, time] of Object.entries(SYNTHETIC_TIMES)) {
      await clickTimeline(time, range);
      await page.screenshot({ path: path.join(screenshotDir, `playback-${name}.png`) });
    }
    // Moved back into the map, the objects before the playhead are judged and the rest are not.
    const middle = await snapshot();
    expect(middle?.judged).toBe(4);
    expect(middle?.counts.count300).toBe(4);
  });

  it('steps frames and jumps with the keyboard while paused', async () => {
    const before = (await snapshot())!;
    await page.keyboard.press('Period');
    const stepped = await waitForPlayback((state) => state.time !== before.time);
    expect(stepped.time - before.time).toBeCloseTo(1000 / 60, 0);
    await page.keyboard.press('Shift+ArrowLeft');
    const jumped = await waitForPlayback((state) => state.time !== stepped.time);
    expect(jumped.time - stepped.time).toBeCloseTo(-5000, 0);
    expect(jumped.playing).toBe(false);
  });

  it('shows a 16:9 output frame between the bars at any window size', async () => {
    for (const [width, height] of [
      [1280, 720],
      [1000, 900],
      [1600, 600],
    ] as const) {
      // The page's viewport is set the same way as in `beforeAll` (it overrides the window size).
      await page.setViewportSize({ width, height });
      await page.waitForFunction(
        (size) => window.innerWidth === size.width && window.innerHeight === size.height,
        { width, height },
      );
      // Let the resize observer refit the frame and a frame draw.
      await page.waitForTimeout(300);
      const boxes = await page.evaluate(() => {
        const box = (selector: string) => {
          const rect = document.querySelector(selector)!.getBoundingClientRect();
          return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
        };
        return {
          canvas: box('.playback-stage canvas'),
          view: box('.playback-view'),
          top: box('.playback-top'),
          bottom: box('.playback-bottom'),
        };
      });
      const { canvas, view, top, bottom } = boxes;
      const where = `${width}x${height}: ${JSON.stringify(boxes)}`;
      // 16:9 within a pixel.
      expect(Math.abs(canvas.width - (canvas.height * 16) / 9), where).toBeLessThanOrEqual(1);
      // As large as fits: it touches the view on two opposite sides.
      const fillsWidth = Math.abs(canvas.width - view.width) <= 1;
      const fillsHeight = Math.abs(canvas.height - view.height) <= 1;
      expect(fillsWidth || fillsHeight, where).toBe(true);
      // Centred in the view, and clear of the top bar and the control bar.
      expect(Math.abs(canvas.x - view.x - (view.width - canvas.width) / 2), where).toBeLessThan(1);
      expect(Math.abs(canvas.y - view.y - (view.height - canvas.height) / 2), where).toBeLessThan(
        1,
      );
      expect(canvas.y, where).toBeGreaterThanOrEqual(top.y + top.height - 0.5);
      expect(canvas.y + canvas.height, where).toBeLessThanOrEqual(bottom.y + 0.5);

      // Toasts go in the top bar, one at a time, and never cover the frame.
      // Keys 4 and 5 choose the speeds 1x and 1.5x; each shows a toast.
      await page.keyboard.press('Digit4');
      await page.keyboard.press('Digit5');
      await page.waitForFunction(
        () => document.querySelector('.toast:not(.is-leaving) .msg')?.textContent === 'Speed 1.5×',
      );
      const toasts = await page.$$eval('.toast', (items) =>
        items.map((item) => {
          const rect = item.getBoundingClientRect();
          return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
        }),
      );
      expect(toasts, where).toHaveLength(1);
      const toast = toasts[0]!;
      const toastWhere = `${where} toast ${JSON.stringify(toast)}`;
      const overlaps =
        toast.x < canvas.x + canvas.width &&
        canvas.x < toast.x + toast.width &&
        toast.y < canvas.y + canvas.height &&
        canvas.y < toast.y + toast.height;
      expect(overlaps, toastWhere).toBe(false);
      expect(toast.y, toastWhere).toBeGreaterThanOrEqual(top.y - 0.5);
      expect(toast.y + toast.height, toastWhere).toBeLessThanOrEqual(top.y + top.height + 0.5);
      await page.screenshot({
        path: path.join(screenshotDir, `playback-frame-${width}x${height}.png`),
      });
    }
  });

  it('pauses when the window is hidden', async () => {
    await page.keyboard.press('Space');
    await waitForPlayback((state) => state.playing);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const paused = await waitForPlayback((state) => !state.playing, 5000);
    expect(paused.status).not.toBe('running');
    // Back to the real property: shown again, it stays paused.
    await page.evaluate(() => {
      delete (document as { visibilityState?: unknown }).visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(200);
    expect((await snapshot())?.playing).toBe(false);
  });

  it('goes back to the library with Esc and logged no console errors', async () => {
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    expect(await page.evaluate(() => window.__ordTest?.playback() ?? null)).toBeNull();
    expect(launched.consoleErrors).toEqual([]);
  });
});
