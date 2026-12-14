// End-to-end check of a style folder made from the style of the thumbnail: the folder is made in
// the thumbnail workspace (one step that Ctrl+Z takes back), the thumbnail's canvas draws what
// is saved in the folder after it, and the other thumbnail styles of the project are as they were.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ThumbnailDesign } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { answerSaveDialog } from './save-dialog.ts';
import { savedProjectWhen } from './saved.ts';
import type { SavedProject } from './saved.ts';
import { chooseStyleMenuItem } from './style-menu.ts';
import { openThumbnailStudio } from './thumbnail-setup.ts';
import { untilValue } from './timing.ts';

let launched: LaunchedApp;
let page: Page;
const ARC_ID = 'builtin:thumbnail.arc';
const DRAFT = /^draft-[0-9a-f]{16}:thumbnail\./;
const MAGENTA = '#ff00ff';

const thumbnailOf = (saved: SavedProject): ThumbnailDesign =>
  saved.project.thumbnail as unknown as ThumbnailDesign;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await openThumbnailStudio(launched);
  await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
  await page.waitForSelector('.playback[data-workspace="thumbnail"] [data-thumb="canvas"]');
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

/** How many pixels of the canvas, in its top left corner, are the magenta the test draws. */
function magentaPixels(): Promise<number> {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.thumb-canvas')!;
    const width = Math.floor(canvas.width * 0.08);
    const height = Math.floor(canvas.height * 0.08);
    const { data } = canvas.getContext('2d')!.getImageData(2, 2, width, height);
    let found = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i]! > 230 && data[i + 1]! < 40 && data[i + 2]! > 230) found++;
    }
    return found;
  });
}

describe('a style folder made from the style of the thumbnail', () => {
  it('is made in one step, and draws what is saved in the folder', async () => {
    const folder = path.join(launched.tempDir, 'my-thumbnail');
    const before = await savedProjectWhen(
      page,
      (project) => thumbnailOf(project).styleId === ARC_ID,
    );
    // An option the person set stays when the folder is made from the style.
    const field = '[data-thumb="panel"] [data-field="option-modsSize"]';
    await page.fill(field, '60');
    await page.press(field, 'Tab');
    await savedProjectWhen(page, (project) => thumbnailOf(project).options.modsSize === 60);
    await answerSaveDialog(launched.app, folder);
    await chooseStyleMenuItem(page, 'new-style-folder', '[data-thumb="styles"]');
    await page.waitForSelector('dialog[data-dialog="new-style-folder"][open]');
    await page.click('dialog[data-dialog="new-style-folder"] [data-action="create"]');
    await page.waitForSelector('[data-thumb="styles"] [data-studio="style-folder"]');
    const made = await savedProjectWhen(page, (project) =>
      DRAFT.test(thumbnailOf(project).styleId),
    );
    // The layers of the thumbnail are as they were.
    expect(thumbnailOf(made).layers).toEqual(thumbnailOf(before).layers);
    expect(thumbnailOf(made).options.modsSize).toBe(60);
    expect(await magentaPixels()).toBe(0);

    // Someone else saves the folder: a magenta square in the corner.
    const file = path.join(folder, 'style.json');
    const manifest = JSON.parse(await readFile(file, 'utf8')) as { root: unknown[] };
    manifest.root.push({
      type: 'rect',
      id: 'mark',
      x: 0,
      y: 0,
      width: 200,
      height: 200,
      fill: MAGENTA,
    });
    await writeFile(file, JSON.stringify(manifest, null, 2));
    await untilValue(magentaPixels, (count) => count > 100, { timeoutMs: 60_000 });
    await savedProjectWhen(
      page,
      (project) => thumbnailOf(project).styleId !== thumbnailOf(made).styleId,
    );

    // Ctrl+Z gives back the style the thumbnail had: the folder's making is one step.
    await page.click('[data-thumb="undo"]');
    await savedProjectWhen(page, (project) => thumbnailOf(project).styleId === ARC_ID);
    await untilValue(magentaPixels, (count) => count === 0, { timeoutMs: 30_000 });
  });
});
