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
import { savedPrefs } from './saved.ts';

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
async function storedVolume(): Promise<unknown> {
  return (await savedPrefs(page)).volume;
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
    expect(await storedVolume()).toEqual({ master: 40, music: 30, effects: 80, listen: 80 });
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
});

describe('the studio’s listening volume', () => {
  const LISTEN = '[data-studio="listen-volume"]';
  const gain = (): Promise<number> =>
    page.evaluate(() => window.__ordTestPreview!.snapshot().audio.gain);
  const gainIs = (expected: number): Promise<unknown> =>
    page.waitForFunction(
      (value) => Math.abs(window.__ordTestPreview!.snapshot().audio.gain - value) < 1e-9,
      expected,
    );

  it('starts at 80 % in the transport row and is the only volume the preview plays at', async () => {
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await page.waitForFunction(() => window.__ordTestPreview?.snapshot().audio.on === true);
    // The player's three volumes (40, 30, 80 %) do nothing in the studio, and their button gives its place.
    expect(await page.isVisible('[data-player="volume"]')).toBe(false);
    expect(await page.inputValue(LISTEN)).toBe('80');
    expect(await page.textContent('[data-studio="listen-read"]')).toBe('80%');
    await gainIs(0.8);
    expect(await page.textContent('[data-studio="listen"]')).toContain('not in the video');
    await mkdir(screenshotDir, { recursive: true });
    for (const [width, height] of [
      [1920, 1080],
      [1280, 720],
    ] as const) {
      await page.setViewportSize({ width, height });
      // A narrow window keeps only the mute button, so the In and Out controls keep their room.
      await expect.poll(() => page.isVisible(LISTEN)).toBe(width >= 1500);
      expect(await page.isVisible('[data-studio="listen-mute"]')).toBe(true);
      await page.screenshot({ path: path.join(screenshotDir, `studio-listen-${width}.png`) });
    }
  });

  it('changes what is heard and keeps it as a machine setting, apart from the player’s volumes', async () => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.locator(LISTEN).fill('30');
    await gainIs(0.3);
    expect(await storedVolume()).toEqual({ master: 40, music: 30, effects: 80, listen: 30 });
    // Muting silences the preview without touching the volume: the slider keeps its place.
    await page.click('[data-studio="listen-mute"]');
    await gainIs(0);
    expect(await page.getAttribute('[data-studio="listen-mute"]', 'aria-pressed')).toBe('true');
    expect(await page.inputValue(LISTEN)).toBe('30');
    expect((await storedVolume()) as { listen: number }).toMatchObject({ listen: 30 });
    // Moving the slider takes the mute off; the button does as well.
    await page.locator(LISTEN).fill('50');
    await gainIs(0.5);
    expect(await page.getAttribute('[data-studio="listen-mute"]', 'aria-pressed')).toBe('false');
    await page.click('[data-studio="listen-mute"]');
    await gainIs(0);
    await page.click('[data-studio="listen-mute"]');
    await gainIs(0.5);
    expect(await gain()).toBe(0.5);
    expect(await storedVolume()).toEqual({ master: 40, music: 30, effects: 80, listen: 50 });
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
