// End-to-end check of the studio's thumbnail workspace, on a synthetic map played by Auto: the
// "Thumbnail" switch shows it (the playback paused, and no key of the player reaching it, even
// from a focused button, checkbox or slider); each template applies (screenshots of each); a
// title is typed in place on the canvas; an element is dragged, and the drag undone; changes of
// a text's style made one after another all stay; a token is typed in by hand in the Data tab;
// the PNG export (through the save dialog, answered by the test) writes a 1280×720 PNG, the same
// bytes twice, also when it starts before another source's data is read; and the design saved
// as a thumbnail style comes back when that profile is applied.
// Screenshots go to test-results/e2e (and ORD_THUMBNAIL_SHOTS, when set).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { StoredProfile } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { osuFile } from '../test-support/osu-file.ts';
import { answerImportDialog, invoke, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { playbackSnapshot, waitForPlayback } from './player.ts';
import type { PlaybackSnapshot } from './player.ts';
import { clickTrackWav } from './synthetic-map.ts';

let launched: LaunchedApp;
let page: Page;

function mapFile(): string {
  const hitObjects: string[] = [];
  for (let time = 1000; time <= 12_000; time += 400) {
    const k = hitObjects.length;
    hitObjects.push(`${80 + ((k * 97) % 350)},${80 + ((k * 61) % 220)},${time},1,0`);
  }
  return osuFile({
    general: { AudioFilename: 'click.wav', AudioLeadIn: 0, Mode: 0 },
    metadata: {
      Title: 'Thumbnail Song',
      Artist: 'Synthetic Artist',
      Creator: 'Test Mapper',
      Version: 'Short',
      BeatmapID: '777',
      BeatmapSetID: '4242',
    },
    difficulty: { HPDrainRate: 4, CircleSize: 4, OverallDifficulty: 6, ApproachRate: 8 },
    timingPoints: ['0,500,4,1,0,70,1,0'],
    hitObjects,
  });
}

async function shot(name: string): Promise<void> {
  // The canvas is drawn once its fonts have loaded and the play's data is read.
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(screenshotDir, `${name}.png`) });
  const extra = process.env.ORD_THUMBNAIL_SHOTS;
  if (extra) {
    await mkdir(extra, { recursive: true });
    await page.screenshot({ path: path.join(extra, `${name}.png`) });
  }
}

/** Answers the next save dialogs with `file`. */
async function answerSaveDialog(file: string): Promise<void> {
  await launched.app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = (async () => ({
      canceled: false,
      filePath: target,
    })) as unknown as typeof dialog.showSaveDialog;
  }, file);
}

/** The width and height a PNG's header gives. */
function pngSize(bytes: Buffer): { width: number; height: number } {
  expect(bytes.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  expect(bytes.subarray(12, 16).toString('latin1')).toBe('IHDR');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

async function fieldValue(selector: string): Promise<string> {
  return page.inputValue(selector);
}

/** The playback once it has had time to react to a key. */
async function settled(): Promise<PlaybackSnapshot> {
  await page.waitForTimeout(300);
  return (await playbackSnapshot(page))!;
}

/** Expects the playback as `still` was: paused, at the same time and speed. */
async function expectStill(still: PlaybackSnapshot, why: string): Promise<void> {
  const now = await settled();
  expect({ playing: now.playing, time: now.time, speed: now.speed }, why).toEqual({
    playing: false,
    time: still.time,
    speed: still.speed,
  });
}

/** Exports the thumbnail to `file` (the save dialog answered), waiting for it to be saved. */
async function exportTo(file: string): Promise<Buffer> {
  await answerSaveDialog(file);
  await page.click('[data-thumb="export"]');
  await page.waitForSelector(`.toast >> text=/Saved ${path.basename(file).replace('.', '\\.')}/`);
  return readFile(file);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  await mkdir(screenshotDir, { recursive: true });
  const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Thumbnail Song.osz');
  await mkdir(path.dirname(archive), { recursive: true });
  await writeFile(
    archive,
    makeZip([
      { name: 'Synthetic Artist - Thumbnail Song (Test Mapper) [Short].osu', data: mapFile() },
      { name: 'click.wav', data: clickTrackWav(16_000), deflate: true },
    ]),
  );
  await answerImportDialog(launched.app, [archive]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  await page.click('#play-button');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(page, (now) => now.playing);
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]');
});

afterAll(async () => {
  await launched?.close();
});

describe('the thumbnail workspace', () => {
  it('shows over the studio, the playback paused', async () => {
    await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
    await page.waitForSelector('.playback[data-workspace="thumbnail"] [data-thumb="canvas"]');
    await waitForPlayback(page, (now) => !now.playing);
    // The play's own data (Auto's) is read for the canvas.
    await page.waitForFunction(() =>
      document.querySelector('[data-thumb="data-strip"]')?.textContent?.includes('Thumbnail Song'),
    );
    const still = await settled();
    expect(still.playing).toBe(false);
    // Space is not the player's while the workspace shows.
    await page.focus('[data-thumb="canvas"]');
    await page.keyboard.press('Space');
    await expectStill(still, 'Space on the canvas');
    // A focused control acts on its keys itself; they never reach the player.
    await page.focus('.thumb-insp [data-tab="data"]');
    await page.keyboard.press('Space');
    await page.waitForSelector('.thumb-insp [data-tab="data"][aria-selected="true"]');
    await expectStill(still, 'Space on a button');
    const box = '[data-thumb-from-source="artist"]';
    await page.focus(box);
    for (const key of ['ArrowRight', 'ArrowLeft', 'Digit2', 'KeyH', 'Comma', 'Period']) {
      await page.keyboard.press(key);
    }
    expect(await page.isChecked(box)).toBe(true);
    await expectStill(still, 'keys on a checkbox');
    await page.focus('[data-thumb="accent"]');
    await page.keyboard.press('Digit3');
    await expectStill(still, 'a digit on the colour input');
    await page.click('.thumb-insp [data-tab="properties"]');
  });

  it('applies each template', async () => {
    for (const id of ['minimal', 'stats-panel', 'bold']) {
      await page.click(`[data-thumb-template="${id}"]`);
      await page.waitForSelector(`[data-thumb-template="${id}"][aria-pressed="true"]`);
      await shot(`thumbnail-${id}`);
    }
  });

  it('types a title in place, moves an element and undoes the move', async () => {
    await page.click('[data-thumb="layers"] [data-layer="title"]');
    await page.waitForSelector('[data-thumb="selection"]:not([hidden])');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-thumb="inline"]');
    await page.fill('[data-thumb="inline"]', 'Typed {pp}pp');
    await page.keyboard.press('Enter');
    await page.waitForSelector('[data-thumb="inline"]', { state: 'detached' });
    expect(await fieldValue('[data-thumb-field="text"]')).toBe('Typed {pp}pp');

    const x = Number(await fieldValue('[data-thumb="panel"] [data-field="x"]'));
    const box = (await page.locator('[data-thumb="selection"]').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 20, { steps: 6 });
    await page.mouse.up();
    await page.waitForFunction(
      (before) =>
        Number(
          (document.querySelector('[data-thumb="panel"] [data-field="x"]') as HTMLInputElement)
            .value,
        ) !== before,
      x,
    );
    await shot('thumbnail-edited');
    await page.click('[data-thumb="undo"]');
    await page.waitForFunction(
      (before) =>
        Number(
          (document.querySelector('[data-thumb="panel"] [data-field="x"]') as HTMLInputElement)
            .value,
        ) === before,
      x,
    );
    // The text typed is kept.
    expect(await fieldValue('[data-thumb-field="text"]')).toBe('Typed {pp}pp');
  });

  it('keeps every change of a text’s style made one after another', async () => {
    await page.click('[data-thumb="layers"] [data-layer="title"]');
    const size = '[data-thumb="panel"] [data-field="Size"]';
    const weight = (value: string) =>
      `[data-thumb="panel"] [data-segmented="Font weight"] [data-value="${value}"]`;
    // A size typed, then a weight chosen at once.
    await page.fill(size, '100');
    await page.click(weight('400'));
    // The panel is drawn again on the next frame, from what the project keeps.
    await expect.poll(() => page.isChecked(weight('400'))).toBe(true);
    await expect.poll(() => fieldValue(size)).toBe('100');
    // A size moved with the keyboard on the slider (the key is the slider's, not the player's),
    // then another weight.
    const still = await settled();
    await page.focus('[data-thumb-slider="Size"]');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expectStill(still, 'arrows on a slider');
    await page.click(weight('900'));
    await expect.poll(() => fieldValue(size)).toBe('102');
    expect(await page.isChecked(weight('900'))).toBe(true);
  });

  it('takes a value typed by hand in the Data tab', async () => {
    await page.click('.thumb-insp [data-tab="data"]');
    await page.uncheck('[data-thumb-from-source="player"]');
    await page.waitForSelector('[data-thumb-manual="player"]');
    await page.fill('[data-thumb-manual="player"]', 'Hand Typed');
    await page.press('[data-thumb-manual="player"]', 'Tab');
    await page.waitForFunction(() =>
      document.querySelector('[data-thumb="data-strip"]')?.textContent?.includes('Hand Typed'),
    );
    // The values listed are those drawn: the status as worked out, the page by the .osu's ids.
    const row = (token: string) => `[data-thumb-from-source="${token}"] ~ .thumb-field__value`;
    expect(await page.textContent(row('status'))).toBe('FC');
    expect(await page.textContent(row('beatmap_url'))).toBe(
      'https://osu.ppy.sh/beatmapsets/4242#osu/777',
    );
    await page.uncheck('[data-thumb-from-source="status"]');
    expect(await fieldValue('[data-thumb-manual="status"]')).toBe('FC');
    await page.check('[data-thumb-from-source="status"]');
    await shot('thumbnail-data');
  });

  it('exports a 1280×720 PNG, the same bytes each time', async () => {
    const folder = path.join(launched.tempDir, 'thumbs');
    await mkdir(folder, { recursive: true });
    const a = await exportTo(path.join(folder, 'first.png'));
    const b = await exportTo(path.join(folder, 'second.png'));
    expect(pngSize(a)).toEqual({ width: 1280, height: 720 });
    expect(a.length).toBeGreaterThan(10_000);
    expect(b.equals(a)).toBe(true);
  });

  it('waits for the data of a source just chosen before it exports', async () => {
    const folder = path.join(launched.tempDir, 'thumbs');
    await page.click('.thumb-insp [data-tab="data"]');
    await page.click('[data-select="thumbnail-source"] .select__btn');
    await page.click('[data-select="thumbnail-source"] [role="option"][data-value="beatmap"]');
    await page.waitForSelector('dialog[data-dialog="thumbnail-source"] [data-thumb-pick-item]');
    await page.click('dialog[data-dialog="thumbnail-source"] [data-thumb-pick-item]');
    // At once, while the beatmap's data is read.
    const early = await exportTo(path.join(folder, 'early.png'));
    await page.waitForFunction(() =>
      document.querySelector('[data-thumb="data-strip"]')?.textContent?.startsWith('Synthetic'),
    );
    const later = await exportTo(path.join(folder, 'later.png'));
    expect(early.equals(later)).toBe(true);
    // Another of the same kind is chosen with the button beside the list.
    await page.click('[data-thumb="choose-source"]');
    await page.waitForSelector('dialog[data-dialog="thumbnail-source"][open]');
    await page.click('dialog[data-dialog="thumbnail-source"] [data-action="cancel"]');
    await page.waitForSelector('dialog[data-dialog="thumbnail-source"]', { state: 'detached' });
    // Back to the project's own play.
    await page.click('[data-select="thumbnail-source"] .select__btn');
    await page.click('[data-select="thumbnail-source"] [role="option"][data-value="project"]');
    await page.waitForFunction(() =>
      document.querySelector('[data-thumb="data-strip"]')?.textContent?.startsWith('Auto'),
    );
  });

  it('saves the design as a thumbnail style, and the profile brings it back', async () => {
    await page.click('[data-thumb="save-style"]');
    await page.waitForSelector('dialog[data-dialog="thumbnail-style"][open]');
    await page.fill('[data-field="style-name"]', 'Thumb look');
    await page.click('dialog[data-dialog="thumbnail-style"] [data-action="confirm"]');
    await page.waitForSelector('dialog[data-dialog="thumbnail-style"]', { state: 'detached' });
    let stored: StoredProfile | undefined;
    await expect
      .poll(async () => {
        const listed = await invoke(page, 'profiles.list', {});
        stored = listed.find((entry) => entry.profile.manifest.name === 'Thumb look');
        return stored !== undefined;
      })
      .toBe(true);
    expect(Object.keys(stored!.profile.parts)).toEqual(['thumb', 'youtube']);
    const thumb = stored!.profile.parts.thumb!;
    expect(thumb.templateId).toBe('bold');
    expect(thumb.fields.player).toEqual({ kind: 'manual', value: 'Hand Typed' });
    expect(thumb.elements.find((element) => element.id === 'title')).toMatchObject({
      text: 'Typed {pp}pp',
    });

    // Another design meanwhile; the profile, applied, brings the saved one back.
    await page.click('[data-thumb-template="stats-panel"]');
    await page.waitForSelector('[data-thumb-template="stats-panel"][aria-pressed="true"]');
    await page.click('[data-segmented="studio-workspace"] [data-value="video"]');
    await page.waitForSelector('.playback[data-workspace="video"]');
    await page.click('[data-tab="presets"]');
    await page.click(`[data-preset="profile:${stored!.id}"]`);
    await page.waitForSelector(`[data-preset="profile:${stored!.id}"][aria-pressed="true"]`);
    await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
    await page.waitForSelector('[data-thumb-template="bold"][aria-pressed="true"]');
    await page.click('[data-thumb="layers"] [data-layer="title"]');
    expect(await fieldValue('[data-thumb-field="text"]')).toBe('Typed {pp}pp');
  });
});
