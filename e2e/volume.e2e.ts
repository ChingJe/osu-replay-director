// End-to-end check of the player's volume popover: its sliders change the
// gains at once and are remembered, and their arrow keys never seek.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { answerImportDialog, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { playbackSnapshot, waitForPlayback } from './player.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';

let launched: LaunchedApp;
let page: Page;

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1280, height: 720 });
});

afterAll(async () => {
  await launched?.close();
});

/** The volumes as stored in the prefs. */
function storedVolume(): Promise<unknown> {
  return page.evaluate(
    () => (JSON.parse(localStorage.getItem('ord.prefs') ?? '{}') as { volume?: unknown }).volume,
  );
}

describe('the volume popover', () => {
  it('starts a playback at the default volumes', async () => {
    const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Synthetic Song.osz');
    await mkdir(path.dirname(archive), { recursive: true });
    await writeFile(
      archive,
      makeZip([
        {
          name: 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu',
          data: syntheticOsuFile('click.wav'),
        },
        { name: 'click.wav', data: clickTrackWav(60_000), deflate: true },
      ]),
    );
    await answerImportDialog(launched.app, [archive]);
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.click('#import-button');
    await page.click('[data-item="import-files"]');
    await page.waitForSelector('#beatmap-sets[data-count="1"]');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Enter');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (state) => state.playing);
    await page.keyboard.press('Space');
    const paused = await waitForPlayback(page, (state) => !state.playing);
    expect(paused.gains.master).toBeCloseTo(0.5, 6);
    expect(paused.gains.music).toBeCloseTo(0.8, 6);
    expect(paused.gains.effects).toBeCloseTo(0.8, 6);
  });

  it('changes and remembers a volume, the arrow keys moving the slider without seeking', async () => {
    const paused = (await playbackSnapshot(page))!;
    await page.click('[data-player="volume"]');
    await page.waitForSelector('[data-volume="popover"]', { state: 'visible' });
    // The popover takes the keyboard to its first slider, the master volume.
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-volume'))).toBe(
      'master',
    );
    for (let k = 0; k < 10; k++) await page.keyboard.press('ArrowLeft');
    await page.locator('[data-volume="music"]').fill('30');
    const after = (await playbackSnapshot(page))!;
    expect(after.gains.master).toBeCloseTo(0.4, 6);
    expect(after.gains.music).toBeCloseTo(0.3, 6);
    expect(after.gains.effects).toBeCloseTo(0.8, 6);
    expect(after.time).toBeCloseTo(paused.time, 3);
    expect(after.playing).toBe(false);
    expect(await storedVolume()).toEqual({ master: 40, music: 30, effects: 80 });
    expect(await page.textContent('[data-volume="popover"]')).toContain('40');
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, 'volume-popover.png') });

    // Esc closes the popover alone, back on its button.
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-volume="popover"]', { state: 'hidden' });
    expect(await page.$('.playback')).not.toBeNull();
    expect(await page.evaluate(() => document.activeElement?.getAttribute('data-player'))).toBe(
      'volume',
    );
  });

  it('plays the next playback at the remembered volumes', async () => {
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Enter');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    const state = await waitForPlayback(page, (snapshot) => snapshot.playing);
    expect(state.gains.master).toBeCloseTo(0.4, 6);
    expect(state.gains.music).toBeCloseTo(0.3, 6);
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
