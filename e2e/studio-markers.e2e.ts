// End-to-end check of the studio's transport and marker lane: the transport row has no Speed
// select in the studio (the player's has it); the marker lane draws each marker in the colour
// of its kind (the player's tokens) with a tip of kind, time and the combo lost; the filter in
// the lane's header hides a kind and is remembered; the next and previous buttons and the keys
// N and Shift+N move the playhead to the next shown marker. The synthetic replay misses its
// second circle and hits the third for a 100.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticReplayFile } from './synthetic-replay.ts';
import { saveShot } from './shots.ts';

let launched: LaunchedApp;
let page: Page;

const OSU_TEXT = syntheticOsuFile('click.wav');

/** The x (page pixels) of the centre of the marker of `kind`, and of the studio's playhead. */
const markerX = async (kind: string): Promise<number> => {
  const box = (await page.locator(`.tl-marker[data-kind="${kind}"]`).boundingBox())!;
  return box.x + box.width / 2;
};
const playheadX = async (): Promise<number> =>
  (await page.locator('[data-studio="playhead"]').boundingBox())!.x;

/** The colour the player's token `variable` is, as the page computes it. */
const tokenColour = (variable: string): Promise<string> =>
  page.evaluate((name) => {
    const probe = document.createElement('i');
    probe.style.color = `var(${name})`;
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, variable);

/** The colour of a marker's head (what its `::after` is painted). */
const headColour = (kind: string): Promise<string> =>
  page.evaluate(
    (selector) => getComputedStyle(document.querySelector(selector)!, '::after').backgroundColor,
    `.tl-marker[data-kind="${kind}"]`,
  );

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  const picked = path.join(launched.tempDir, 'picked');
  await mkdir(picked, { recursive: true });
  const set = path.join(picked, 'Synthetic Artist - Synthetic Song.osz');
  const replay = path.join(picked, 'Synthetic Player - Synthetic Song.osr');
  await writeFile(
    set,
    makeZip([
      { name: 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu', data: OSU_TEXT },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  await writeFile(replay, syntheticReplayFile(OSU_TEXT));
  await answerImportDialog(launched.app, [set, replay]);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  await page.locator('.library-set', { hasText: 'Synthetic Song' }).click();
  await page.click('#detail [data-replay] [data-action="play-replay"]');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(page, (now) => now.playing);
  await page.keyboard.press('Space');
  await waitForPlayback(page, (now) => !now.playing);
});

afterAll(async () => {
  await launched?.close();
});

describe('the transport row', () => {
  it('has the Speed select in the player, and not in the studio', async () => {
    expect(await page.locator('[data-select="speed"]').isVisible()).toBe(true);
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    expect(await page.locator('[data-select="speed"]').isVisible()).toBe(false);
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback:not([data-studio])');
    expect(await page.locator('[data-select="speed"]').isVisible()).toBe(true);
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
  });
});

describe('the studio marker lane', () => {
  it('draws each kind in the player’s colour, with a tip of kind and time', async () => {
    await page.waitForSelector('.tl-marker[data-kind="miss"]');
    expect(await page.locator('.tl-marker').count()).toBe(2);
    expect(await headColour('miss')).toBe(await tokenColour('--color-judge-miss'));
    expect(await headColour('hit100')).toBe(await tokenColour('--color-judge-100'));
    expect(await headColour('miss')).not.toBe(await headColour('hit100'));
    const missTip = (await page.getAttribute('.tl-marker[data-kind="miss"]', 'data-tip'))!;
    expect(missTip).toMatch(/^Miss · \d+:\d\d\.\d\d · combo \d+ → 0$/);
    expect(await page.getAttribute('.tl-marker[data-kind="hit100"]', 'data-tip')).toMatch(
      /^100 · \d+:\d\d\.\d\d/,
    );
    expect(await page.textContent('[data-act="marker-filter"]')).toContain('4/4');
    await saveShot(page, 'studio-markers-lane.png');
  });

  it('hides a kind with the filter, remembers it, and counts the kinds', async () => {
    await page.click('[data-act="marker-filter"]');
    await page.waitForSelector('[data-menu="markers"]');
    expect(
      await page.textContent('[data-menu="markers"] label:has([data-marker-kind="miss"])'),
    ).toContain('1');
    await page.uncheck('[data-marker-kind="miss"]');
    await page.waitForSelector('.tl-marker[data-kind="miss"]', { state: 'detached' });
    expect(await page.locator('.tl-marker[data-kind="hit100"]').count()).toBe(1);
    expect(await page.textContent('[data-act="marker-filter"]')).toContain('3/4');
    await saveShot(page, 'studio-markers-filter.png');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-menu="markers"]', { state: 'detached' });
    // Kept on this computer: the studio opened again draws the same.
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback:not([data-studio])');
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    expect(await page.locator('.tl-marker[data-kind="miss"]').count()).toBe(0);
    expect(await page.evaluate(() => window.localStorage.getItem('ord.studio.markerKinds'))).toBe(
      JSON.stringify(['sliderBreak', 'hit100', 'hit50']),
    );
  });

  it('jumps to the next shown marker with the button and the key, and back', async () => {
    // Miss hidden: the next marker from the start is the 100.
    await page.click('[data-act="marker-next"]');
    await expect
      .poll(async () => Math.abs((await playheadX()) - (await markerX('hit100'))))
      .toBeLessThan(3);
    // Nothing after it: the playhead stays.
    const at = await playheadX();
    await page.click('[data-act="marker-next"]');
    await page.waitForTimeout(200);
    expect(await playheadX()).toBe(at);
    // Back to the start with the miss shown again: Shift+N goes to the miss before the 100.
    await page.click('[data-act="marker-filter"]');
    await page.check('[data-marker-kind="miss"]');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.tl-marker[data-kind="miss"]');
    await page.keyboard.press('Shift+KeyN');
    await expect
      .poll(async () => Math.abs((await playheadX()) - (await markerX('miss'))))
      .toBeLessThan(3);
    await page.keyboard.press('KeyN');
    await expect
      .poll(async () => Math.abs((await playheadX()) - (await markerX('hit100'))))
      .toBeLessThan(3);
    expect(await page.textContent('[data-act="marker-filter"]')).toContain('4/4');
  });
});
