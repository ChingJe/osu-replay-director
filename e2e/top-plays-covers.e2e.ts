// End-to-end check of the covers in front of the lines of a results card's Top plays list, on a
// synthetic map and its replay with the osu! API answered by made-up data and the website's image
// host by made-up pictures (see fake-online.ts). A score whose cover the card downloaded shows it;
// a score whose cover address the website named but the host did not serve, and a score with no
// address, show the empty frame; the list asks for no picture itself (the image host and the API
// are asked the same things before and after the list is scrolled and its lines are selected); a
// cover typed for a score shows that picture and not the website's; and a long title is cut
// inside its own cell, short of the mods and the pp. The last test saves a picture of the list.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { solidPng } from '../test-support/images.ts';
import { coverAddress, fakeImageHost, fakeOnlineAnswers, onlineAsks } from './fake-online.ts';
import { waitForInspector } from './inspector.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import { SAVES_SHOTS, saveShot } from './shots.ts';
import { openSyntheticReplayStudio } from './studio-elements.ts';
import { selectClipAndShow } from './timeline-parts.ts';

let launched: LaunchedApp;
let page: Page;
let picture: string;
let imageRequests: () => Promise<string[]>;

/** The best scores of the made-up player (fictional): a title and its pp, best first. */
const BEST: readonly (readonly [string, number])[] = [
  ['Fake Song One', 300],
  ['Fake Song Two', 200],
  ['Fake Song Three', 60],
];
const WEBSITE_GREEN: readonly number[] = [0, 200, 0];
const TYPED_MAGENTA: readonly number[] = [255, 0, 255];
const INSPECTOR = '[data-studio="inspector"]';
const LIST = `${INSPECTOR} [data-studio="top-plays-list"]`;
const LINE = (id: string): string => `${LIST} [data-row="${id}"]`;

/** The colour (RGB) in the middle of the cover canvas of the line `id`; null while it has none painted. */
function coverColour(id: string): Promise<number[] | null> {
  return page.evaluate((selector) => {
    const canvas = document.querySelector(`${selector} .studio-rows__cover canvas`);
    if (!(canvas instanceof HTMLCanvasElement) || canvas.width < 2) return null;
    const pixel = canvas
      .getContext('2d')!
      .getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1);
    return pixel.data[3] === 0 ? null : [...pixel.data].slice(0, 3);
  }, LINE(id));
}

/** Whether the line `id` shows the empty frame: no canvas and the frame's own class. */
function isEmptyFrame(id: string): Promise<boolean> {
  return page.evaluate((selector) => {
    const cover = document.querySelector(`${selector} .studio-rows__cover`);
    if (cover === null) return false;
    return cover.classList.contains('is-empty') && cover.querySelector('canvas') === null;
  }, LINE(id));
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  const folder = path.join(launched.tempDir, 'pictures');
  await mkdir(folder, { recursive: true });
  picture = path.join(folder, 'Cover.png');
  await writeFile(picture, solidPng(160, 90, [...TYPED_MAGENTA, 255] as never));
  await fakeOnlineAnswers(launched, { topPlays: BEST, covers: true });
  // The first score's cover is served; the second one's address is named but not served (a 404).
  imageRequests = await fakeImageHost(launched, {
    [coverAddress(0)]: solidPng(320, 120, [...WEBSITE_GREEN, 255] as never),
  });
  await openSyntheticReplayStudio(launched);
  await selectClipAndShow(page, '[data-clip="results"]');
  await waitForInspector(page);
  await page.waitForSelector(LIST);
}, 240_000);

afterAll(async () => {
  await launched?.close();
});

describe('the covers of the Top plays list of a results card clip', () => {
  it('shows the downloaded cover of a score, and the empty frame for the others', async () => {
    const colour = await untilValue(
      () => coverColour('s:9000'),
      (found) => found !== null,
    );
    expect(colour).toEqual(WEBSITE_GREEN);
    expect(await isEmptyFrame('s:9001')).toBe(true);
    expect(await isEmptyFrame('s:9002')).toBe(true);
  });

  it('asks for nothing itself when it is scrolled and its lines are selected', async () => {
    const images = await imageRequests();
    const asks = await onlineAsks(launched);
    await page.evaluate((selector) => {
      const list = document.querySelector(selector)!;
      list.scrollTop = list.scrollHeight;
      list.scrollTop = 0;
    }, LIST);
    for (const id of ['s:9001', 's:9002', 's:9000'])
      await page.click(`${LINE(id)} .studio-rows__name`);
    await untilValue(
      () => coverColour('s:9000'),
      (found) => found !== null,
    );
    expect(await imageRequests()).toEqual(images);
    expect(await onlineAsks(launched)).toEqual(asks);
  });

  it('shows a cover typed for a score, not the website’s', async () => {
    await page.click(`${LINE('s:9000')} .studio-rows__name`);
    await answerImportDialog(launched.app, [picture]);
    await page.click(`${INSPECTOR} [data-prop="topPlays:cover"] [data-asset-pick="cover"]`);
    const colour = await untilValue(
      () => coverColour('s:9000'),
      (found) => found !== null && found[0] === TYPED_MAGENTA[0],
      { timeoutMs: 30_000 },
    );
    expect(colour).toEqual(TYPED_MAGENTA);
    // Filling the whole cell, like a website cover.
    const box = await page.locator(`${LINE('s:9000')} .studio-rows__cover canvas`).boundingBox();
    expect(box!.width).toBeCloseTo(20, 0);
    expect(box!.height).toBeCloseTo(14, 0);
  });

  it('cuts a long title in its own cell, short of the cover, the mods and the pp', async () => {
    const long = 'W'.repeat(15) + '長'.repeat(65);
    const field = `${INSPECTOR} [data-prop="topPlays:title"] [data-field="top-title"]`;
    await page.fill(field, long);
    await page.locator(field).blur();
    await untilValue(
      () => page.textContent(`${LINE('s:9000')} .studio-rows__name`),
      (text) => (text ?? '').startsWith('WWWW'),
    );
    const boxes = await page.evaluate((selector) => {
      const line = document.querySelector(selector)!;
      const box = (name: string) => {
        const rect = line.querySelector(name)!.getBoundingClientRect();
        return { left: rect.left, right: rect.right };
      };
      const row = line.getBoundingClientRect();
      return {
        row: { left: row.left, right: row.right },
        cover: box('.studio-rows__cover'),
        name: box('.studio-rows__name'),
        origin: box('.studio-rows__origin'),
        value: box('.studio-rows__value'),
      };
    }, LINE('s:9000'));
    expect(boxes.cover.right).toBeLessThanOrEqual(boxes.name.left);
    expect(boxes.name.right).toBeLessThanOrEqual(boxes.origin.left);
    expect(boxes.origin.right).toBeLessThanOrEqual(boxes.value.left);
    expect(boxes.value.right).toBeLessThanOrEqual(boxes.row.right);
  });

  it.runIf(SAVES_SHOTS)('saves a picture of the list', async () => {
    await saveShot(page.locator(LIST), 'top-plays-covers');
  });
});
