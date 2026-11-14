// End-to-end check that a picture put on the timeline (the Media tab's Add, or dropped from the
// desktop) is drawn on the studio's monitor, at a time when a card is on screen and at a time when
// the play is: the pixels of the preview's canvas, in the box of the picture's element, have the
// colour of the picture. Screenshots go to test-results/e2e.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { solidPng } from '../test-support/images.ts';
import { invoke, launchApp, sleep, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { dragOver, letGo, pickUpFiles } from './drop-files.ts';
import { addFileThroughPanel, putRowOnTimeline } from './media-panel.ts';
import { previewPixels } from './preview-rig.ts';
import { savedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { openAutoStudio } from './studio-elements.ts';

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

/** The colour (RGB) of the preview at the centre of the element's box at video time `ms`. */
async function colourOfElement(elementId: string, ms: number): Promise<number[]> {
  const pixels = await previewPixels(page, ms);
  const info = await page.evaluate((id) => {
    const preview = window.__ordTestPreview!;
    return { size: preview.snapshot().size!, rect: preview.rects()[id] };
  }, elementId);
  if (info.rect === undefined) throw new Error(`The preview has no box for ${elementId}`);
  const scale = info.size.width / 1920;
  const x = Math.round((info.rect.x + info.rect.width / 2) * scale);
  const y = Math.round((info.rect.y + info.rect.height / 2) * scale);
  const at = (y * info.size.width + x) * 4;
  return [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!];
}

/** Waits (a picture is read and decoded after it is put on the timeline) until the centre of the element is `red`. */
async function expectRed(elementId: string, ms: number): Promise<void> {
  let colour: number[] = [];
  for (let attempt = 0; attempt < 20; attempt++) {
    colour = await colourOfElement(elementId, ms);
    if (colour[0]! > 150 && colour[1]! < 100 && colour[2]! < 100) {
      console.info(`picture drawn at ${ms} ms after ${attempt} retries`);
      return;
    }
    await sleep(500);
  }
  await saveShot(page, `media-picture-drawn-missing-${ms}`);
  expect(colour, `the picture at ${ms} ms`).toEqual([200, 60, 60]);
}

/** The element of the saved project that shows the file `name` of the library (once it is placed). */
async function elementShowing(name: string): Promise<string> {
  return until(
    async () => {
      const file = (await invoke(page, 'assets.list', {})).find((entry) => entry.name === name);
      if (file === undefined) return null;
      const { project } = await savedProject(page);
      const found = project.layout.elements.filter(
        (element) => element.options.file === file.sha256,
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
    await sleep(500);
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
  const box = (await page.locator('[data-studio="monitor"]').boundingBox())!;
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  for (const ms of [3000, 12_000]) {
    await playheadAt(ms);
    await pickUpFiles(page, [file]);
    await dragOver(page, point);
    await letGo(page, point);
    await expectRed(await elementShowing('dropped.png'), ms + 500);
    await saveShot(page, `media-picture-drawn-dropped-${ms}`);
    await page.keyboard.press('Control+z');
    await sleep(500);
  }
}, 180_000);
