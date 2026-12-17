// End-to-end check of the thumbnail styles of the looks, on a
// synthetic map played by Auto: each is chosen in the thumbnail workspace and draws a picture of
// its own; a caption typed in the Data tab reaches the canvas (and takes the generated one away
// when it is empty); a result typed in (misses, slider breaks) changes the picture; and each
// style exports as a PNG of the size chosen, the same bytes every time. Screenshots go to
// test-results/e2e.
import { LOOK_IDS } from '../packages/core/src/theme/looks.ts';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { saveShot } from './shots.ts';
import {
  SET_ACCENTS,
  chooseSet,
  exportThumbnail,
  openThumbnailWorkspace,
  setAccent,
  setTile,
  typeToken,
} from './thumbnail-sets-rig.ts';
import { openThumbnailStudio } from './thumbnail-setup.ts';

let launched: LaunchedApp;
let page: Page;
let folder: string;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openThumbnailStudio(launched);
  await openThumbnailWorkspace(page, 'Thumbnail Song');
  folder = path.join(launched.tempDir, 'set-thumbs');
  await mkdir(folder, { recursive: true });
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

/** The canvas of the thumbnail as a base64 PNG: what the page draws, to tell pictures apart. */
function canvasPicture(): Promise<string> {
  return page.evaluate(() =>
    document.querySelector<HTMLCanvasElement>('.thumb-canvas')!.toDataURL('image/png'),
  );
}

/** Waits until the canvas shows a picture other than `before`, and returns it. */
async function changedFrom(before: string): Promise<string> {
  let now = before;
  await expect
    .poll(async () => {
      now = await canvasPicture();
      return now !== before;
    })
    .toBe(true);
  return now;
}

/** Waits until the canvas shows exactly `picture` again. */
async function settlesTo(picture: string): Promise<void> {
  await expect.poll(canvasPicture).toBe(picture);
}

describe('the thumbnail styles of the sets', () => {
  it('are listed in the style picker, each with a tile', async () => {
    const tiles = await page
      .locator('[data-thumb="styles"] [data-style^="builtin:"]')
      .evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.style));
    expect(tiles).toEqual(LOOK_IDS.map((style) => `builtin:thumbnail.${style}`));
    for (const style of LOOK_IDS) {
      expect(await page.locator(`${setTile(style)} canvas`).count()).toBe(1);
    }
  });

  it('each draws a picture of its own on the canvas', async () => {
    const pictures = new Set<string>();
    for (const style of LOOK_IDS) {
      await chooseSet(page, style);
      await setAccent(page, SET_ACCENTS[style]);
      const picture = await canvasPicture();
      expect(pictures.has(picture), `${style} draws like another`).toBe(false);
      pictures.add(picture);
      await saveShot(page, `thumbnail-set-${style}`);
    }
    expect(pictures.size).toBe(LOOK_IDS.length);
  });

  it('shows what is typed as the caption, and nothing for an empty caption', async () => {
    await chooseSet(page, 'arc');
    const generated = await canvasPicture();
    await typeToken(page, 'caption', '#2 {FL} FC');
    const typed = await changedFrom(generated);
    // Another caption, another picture; none, another again.
    await typeToken(page, 'caption', '#1 {HDDT} 3x');
    const other = await changedFrom(typed);
    await typeToken(page, 'caption', '');
    const empty = await changedFrom(other);
    expect(empty).not.toBe(typed);
    // Braces that do not pair up are shown as typed, whatever their place.
    await typeToken(page, 'caption', '{unfinished');
    await changedFrom(empty);
    // Back to the generated caption.
    await typeToken(page, 'caption', null);
    await settlesTo(generated);
  });

  it('follows a result typed in: the misses and the slider breaks', async () => {
    await chooseSet(page, 'block');
    const full = await canvasPicture();
    await typeToken(page, 'misses', '3');
    const missed = await changedFrom(full);
    await typeToken(page, 'sliderbreaks', '2');
    const both = await changedFrom(missed);
    await typeToken(page, 'misses', '0');
    const breaksOnly = await changedFrom(both);
    expect(new Set([full, missed, both, breaksOnly]).size).toBe(4);
    await typeToken(page, 'misses', null);
    await typeToken(page, 'sliderbreaks', null);
    await settlesTo(full);
  });

  it('exports every one as a PNG at 1280 x 720, the same bytes each time, one of its own', async () => {
    const exported = new Set<string>();
    for (const style of LOOK_IDS) {
      await chooseSet(page, style);
      const first = await exportThumbnail(launched, path.join(folder, `${style}-a.png`));
      const second = await exportThumbnail(launched, path.join(folder, `${style}-b.png`));
      expect(first.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      expect({ width: first.readUInt32BE(16), height: first.readUInt32BE(20) }).toEqual({
        width: 1280,
        height: 720,
      });
      expect(second.equals(first), `${style} exports the same bytes`).toBe(true);
      exported.add(first.toString('base64'));
    }
    expect(exported.size).toBe(LOOK_IDS.length);
  });
});
