// End-to-end check that a picture put on the timeline (the Media tab's Add, or dropped from the
// desktop) is drawn on the studio's monitor, at a time when a card is on screen and at a time when
// the play is: the pixels of the preview's canvas, in the box of the picture's element, have the
// colour of the picture. Screenshots go to test-results/e2e.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { solidPng } from '../test-support/images.ts';
import { invoke, launchApp } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import { dragOver, letGo, pickUpFiles } from './drop-files.ts';
import { addFileThroughPanel, putRowOnTimeline } from './media-panel.ts';
import { previewPixels } from './preview-rig.ts';
import { saveShot } from './shots.ts';
import { openAutoStudio, savedElementClip, savedElementClips } from './studio-elements.ts';
import { stillBox } from './layout.ts';

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openAutoStudio(launched);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.click('[data-tab="media"]');
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

/** The colour (RGB) of the preview at the centre of the box of the clip `clipId` at video time `ms`. */
async function colourOfElement(clipId: string, ms: number): Promise<number[]> {
  const pixels = await previewPixels(page, ms);
  const size = await page.evaluate(() => window.__ordTestPreview!.snapshot().size!);
  // A picture put on the timeline has a box of its own.
  const rect = (await savedElementClip(page, clipId)).transform.rect;
  if (rect === null) throw new Error(`The clip ${clipId} has no box`);
  const scale = size.width / 1920;
  const x = Math.round((rect.x + rect.width / 2) * scale);
  const y = Math.round((rect.y + rect.height / 2) * scale);
  const at = (y * size.width + x) * 4;
  return [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!];
}

/** Waits (a picture is read and decoded after it is put on the timeline) until the centre of the element is `red`. */
async function expectRed(elementId: string, ms: number): Promise<void> {
  const isRed = (colour: number[]): boolean =>
    colour[0]! > 150 && colour[1]! < 100 && colour[2]! < 100;
  let colour: number[] = [];
  try {
    colour = await untilValue(() => colourOfElement(elementId, ms), isRed, {
      timeoutMs: 10_000,
      intervalMs: 500,
    });
  } catch {
    await saveShot(page, `media-picture-drawn-missing-${ms}`);
    colour = await colourOfElement(elementId, ms);
  }
  expect(isRed(colour), `the picture at ${ms} ms: ${JSON.stringify(colour)}`).toBe(true);
}

/** The (last) clip of the saved project that shows the file `name` of the library (once it is placed). */
async function elementShowing(name: string): Promise<string> {
  return untilValue(
    async () => {
      const file = (await invoke(page, 'assets.list', {})).find((entry) => entry.name === name);
      if (file === undefined) return null;
      const found = (await savedElementClips(page)).filter(
        (clip) => clip.options.file === file.sha256,
      );
      return found.at(-1)?.id ?? null;
    },
    (id) => id !== null,
    { timeoutMs: 60_000 },
  ) as Promise<string>;
}

/** Puts the playhead at video time `ms` (a click on the ruler). */
async function playheadAt(ms: number): Promise<void> {
  const lane = await page.locator('[data-lane="ruler"]').boundingBox();
  const px = Number(await page.getAttribute('[data-px-per-ms]', 'data-px-per-ms'));
  await page.mouse.click(lane!.x + ms * px, lane!.y + lane!.height / 2);
}

it('draws a picture added from the Media tab, over a card and over the play', async () => {
  const dir = path.join(launched.tempDir, 'pictures');
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, 'added.png');
  await writeFile(file, solidPng(64, 32, [200, 60, 60, 255]));
  await addFileThroughPanel(launched, file);
  for (const ms of [3000, 12_000]) {
    await playheadAt(ms);
    await putRowOnTimeline(page, 'added.png');
    await expectRed(await elementShowing('added.png'), ms + 500);
    await saveShot(page, `media-picture-drawn-added-${ms}`);
    await page.keyboard.press('Control+z');
  }
}, 180_000);

it('draws a picture dropped on the monitor, over a card and over the play', async () => {
  const dir = path.join(launched.tempDir, 'pictures');
  const file = path.join(dir, 'dropped.png');
  // Not the bytes of the first picture: the library names a file by its content.
  await writeFile(file, solidPng(80, 40, [200, 60, 60, 255]));
  const box = await stillBox(page.locator('[data-studio="monitor"]'));
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  for (const ms of [3000, 12_000]) {
    await playheadAt(ms);
    const clipsBefore = (await savedElementClips(page)).length;
    await pickUpFiles(page, [file]);
    await dragOver(page, point);
    await letGo(page, point);
    await expectRed(await elementShowing('dropped.png'), ms + 500);
    await saveShot(page, `media-picture-drawn-dropped-${ms}`);
    await page.keyboard.press('Control+z');
    // The drop is undone: the next one starts from the clips there were before it.
    await untilValue(
      async () => (await savedElementClips(page)).length,
      (count) => count === clipsBefore,
    );
  }
}, 180_000);
