// End-to-end checks that a paused playback can always be played again after
// the user has been away from the window: a menu left open while the window
// was in the background gives the keyboard back.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { answerImportDialog, launchApp } from './launch.ts';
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

/** Pauses the playback with Space, from wherever the focus is not taken. */
async function pause(): Promise<void> {
  if ((await playbackSnapshot(page))?.playing) await page.keyboard.press('Space');
  await waitForPlayback(page, (state) => !state.playing, 5000);
}

/** The window loses the focus to another one, then gets it back. */
async function leaveWindowAndComeBack(): Promise<void> {
  await page.evaluate(() => {
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
  });
}

describe('playing again after leaving the window', () => {
  it('starts an Auto playback of a synthetic beatmap', async () => {
    const archive = path.join(launched.tempDir, 'picked', 'Synthetic Artist - Synthetic Song.osz');
    await mkdir(path.dirname(archive), { recursive: true });
    await writeFile(
      archive,
      makeZip([
        {
          name: 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu',
          data: syntheticOsuFile('click.wav'),
        },
        // Long enough that the playback never reaches its end in this file.
        { name: 'click.wav', data: clickTrackWav(60_000), deflate: true },
      ]),
    );
    await answerImportDialog(launched.app, [archive]);
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.click('#import-button');
    await page.waitForSelector('#beatmap-sets[data-count="1"]');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Enter');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (state) => state.playing);
    await pause();
  });

  it('plays with Space after the speed menu was left open in the background', async () => {
    const before = (await playbackSnapshot(page))!;
    await page.click('[data-select="speed"] .select__btn');
    await page.waitForSelector('[data-select="speed"] [role="option"]', { state: 'visible' });
    await leaveWindowAndComeBack();
    await page.keyboard.press('Space');
    const playing = await waitForPlayback(page, (state) => state.playing, 5000);
    expect(playing.speed).toBe(before.speed);
    expect(await page.isVisible('[data-select="speed"] [role="option"]')).toBe(false);
    await pause();
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
