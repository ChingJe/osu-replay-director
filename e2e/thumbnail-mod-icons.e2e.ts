// End-to-end check of the skin of the thumbnail's mod icons and its Mods size, in the running
// studio on a synthetic map played by Auto with the mods HD and NF, and two skins made at test time
// (one has the icon of HD, drawn with transparent edges; the other has no mod icon at all):
//  - the thumbnail has a Mod icons choice after its Accent, which starts at Text badges, is one
//    step of the project's history, and is the thumbnail's own;
//  - the skin's icon changes the picture of the canvas, and the exported PNG, which is the same
//    bytes each time; a skin with no mod icon draws what the text badges draw;
//  - the Mods size of the style is in its Properties, a new thumbnail has 72, Reset options gives
//    52, and a change of it changes the picture.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ThumbnailDesign } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodePng } from '../packages/builtin-skin/src/png.ts';
import { makeZip } from '../test-support/archives.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { savedProjectWhen } from './saved.ts';
import type { SavedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { exportThumbnail, openThumbnailWorkspace } from './thumbnail-sets-rig.ts';
import { openThumbnailStudio } from './thumbnail-setup.ts';

let launched: LaunchedApp;
let page: Page;
let folder: string;

const ICON_SKIN = 'Icon Skin';
const PLAIN_SKIN = 'Plain Skin';
const CONTROL = '[data-thumb="mod-icons"]';
const SELECT = `${CONTROL} [data-select="thumb-mod-icons"]`;
const SIZE = '[data-thumb="panel"] [data-field="option-modsSize"]';

const thumbnailOf = (saved: SavedProject): ThumbnailDesign =>
  saved.project.thumbnail as unknown as ThumbnailDesign;

/** An icon of `width`×`height` pixels with a transparent margin of 10 pixels all around. */
function iconPng(
  width: number,
  height: number,
  rgb: readonly [number, number, number],
): Uint8Array {
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 10; y < height - 10; y++) {
    for (let x = 10; x < width - 10; x++) pixels.set([...rgb, 255], (y * width + x) * 4);
  }
  return encodePng(width, height, pixels);
}

async function skinIdOf(name: string): Promise<string> {
  const skins = await invoke(page, 'library.listSkins', {});
  return skins.find((skin) => skin.name === name)!.id;
}

/** The canvas of the thumbnail as a base64 PNG: what the page draws, to tell pictures apart. */
const canvasPicture = (): Promise<string> =>
  page.evaluate(() =>
    document.querySelector<HTMLCanvasElement>('.thumb-canvas')!.toDataURL('image/png'),
  );

/** Waits until the canvas shows a picture other than `before`, and returns it (settled). */
async function changedFrom(before: string): Promise<string> {
  await expect.poll(async () => (await canvasPicture()) !== before).toBe(true);
  let now = await canvasPicture();
  // The icons arrive after the choice: the picture is settled when two reads agree.
  await expect
    .poll(async () => {
      const again = await canvasPicture();
      const same = again === now;
      now = again;
      return same;
    })
    .toBe(true);
  return now;
}

/** Chooses the option `value` ('' is Text badges) of the Mod icons choice. */
async function choose(value: string): Promise<void> {
  await page.click(`${SELECT} .select__btn`);
  await page.click(`${SELECT} [role="option"][data-value="${value}"]`);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  const picked = path.join(launched.tempDir, 'picked');
  await mkdir(picked, { recursive: true });
  const archives: [string, { name: string; data: Buffer }[]][] = [
    [
      ICON_SKIN,
      [{ name: 'selection-mod-hidden.png', data: Buffer.from(iconPng(88, 64, [250, 190, 40])) }],
    ],
    [PLAIN_SKIN, [{ name: 'cursor.png', data: Buffer.from(iconPng(40, 40, [90, 90, 90])) }]],
  ];
  const files: string[] = [];
  for (const [name, entries] of archives) {
    const file = path.join(picked, `${name}.osk`);
    await writeFile(
      file,
      makeZip([{ name: 'skin.ini', data: `[General]\nName: ${name}\nAuthor: e2e\n` }, ...entries]),
    );
    files.push(file);
  }
  await answerImportDialog(launched.app, files);
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForFunction(async () => {
    const result = await window.ord?.invoke('library.listSkins', {});
    return (
      result?.ok === true &&
      ['Icon Skin', 'Plain Skin'].every((name) => result.value.some((s) => s.name === name))
    );
  });
  await openThumbnailStudio(launched, ['HD', 'NF']);
  await openThumbnailWorkspace(page, 'Thumbnail Song');
  folder = path.join(launched.tempDir, 'mod-icon-thumbs');
  await mkdir(folder, { recursive: true });
}, 300_000);

afterAll(async () => {
  await launched?.close();
});

describe('the thumbnail’s Mod icons', () => {
  it('is after the Accent, says Text badges, and has the thumbnail’s own tooltip', async () => {
    await page.waitForSelector(CONTROL);
    expect(await page.getAttribute(CONTROL, 'data-tip')).toBe(
      'Draw each mod of this thumbnail with the icon of this skin. A mod the skin has no icon for keeps its text badge. This is the thumbnail’s own choice.',
    );
    expect(await page.textContent(`${SELECT} .select__btn`)).toContain('Text badges');
    const order = await page
      .locator('.thumb-head > *')
      .evaluateAll((nodes) =>
        nodes.slice(0, 2).map((node) => (node as HTMLElement).dataset.thumb ?? node.className),
      );
    expect(order[1]).toBe('mod-icons');
  });

  it('draws the skin’s icons on the canvas and in the exported PNG, the same bytes each time', async () => {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const badges = await canvasPicture();
    const badgesPng = await exportThumbnail(launched, path.join(folder, 'badges.png'));
    const iconSkin = await skinIdOf(ICON_SKIN);
    const clipsBefore = JSON.stringify((await savedProjectWhen(page, () => true)).project.timeline);
    await choose(iconSkin);
    const saved = await savedProjectWhen(page, (s) => thumbnailOf(s).skinId === iconSkin);
    expect(thumbnailOf(saved).skinId).toBe(iconSkin);
    await page.waitForSelector(`${CONTROL}[data-icons="some"]`);
    // The video's clips are as they were: the thumbnail's skin is not one of theirs.
    expect(JSON.stringify(saved.project.timeline)).toBe(clipsBefore);
    const icons = await changedFrom(badges);
    await saveShot(page, 'thumbnail-mod-icons');
    const first = await exportThumbnail(launched, path.join(folder, 'icons-a.png'));
    const second = await exportThumbnail(launched, path.join(folder, 'icons-b.png'));
    expect(second.equals(first)).toBe(true);
    expect(first.equals(badgesPng)).toBe(false);
    // One step of the history: undone, the text badges are back, exactly.
    await page.click('[data-thumb="undo"]');
    await page.waitForSelector('.toast >> text=Undid: Mod icons of Thumbnail');
    await savedProjectWhen(page, (s) => thumbnailOf(s).skinId === undefined);
    await expect.poll(canvasPicture).toBe(badges);
    await page.click('[data-thumb="redo"]');
    await savedProjectWhen(page, (s) => thumbnailOf(s).skinId === iconSkin);
    await expect.poll(canvasPicture).toBe(icons);
  });

  it('draws the text badges for a skin with no mod icon', async () => {
    await choose('');
    await savedProjectWhen(page, (s) => thumbnailOf(s).skinId === undefined);
    await expect.poll(async () => (await canvasPicture()).length).toBeGreaterThan(0);
    const badges = await canvasPicture();
    await choose(await skinIdOf(PLAIN_SKIN));
    await savedProjectWhen(page, (s) => thumbnailOf(s).skinId !== undefined);
    // The skin's files are read (it has no icon): only then is the picture compared.
    await page.waitForSelector(`${CONTROL}[data-icons="none"]`);
    await expect.poll(canvasPicture).toBe(badges);
    await choose('');
  });
});

describe('the thumbnail’s Mods size', () => {
  it('is 72 in a new thumbnail, changes the picture, and is 52 after Reset options', async () => {
    const saved = await savedProjectWhen(page, (s) => thumbnailOf(s).options !== undefined);
    expect(thumbnailOf(saved).options.modsSize).toBe(72);
    await page.click('[data-thumb="layers"] [data-layer="style"]');
    const before = await canvasPicture();
    await page.waitForSelector(SIZE);
    await page.fill(SIZE, '90');
    await page.press(SIZE, 'Tab');
    await savedProjectWhen(page, (s) => thumbnailOf(s).options.modsSize === 90);
    await changedFrom(before);
    await page.click('[data-studio="reset-style-options"]');
    await savedProjectWhen(page, (s) => thumbnailOf(s).options.modsSize === 52);
    expect(await page.inputValue(SIZE)).toBe('52');
  });
});

describe('the console', () => {
  it('logged no errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
