// End-to-end check that a replay can be opened straight in the studio from the library: the "…"
// menu of a replay row (in the beatmap's detail panel and in the Replays tab) and the Replays
// tab's panel button play the replay with the studio open, where "Play" opens the playback view.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticReplayFile } from './synthetic-replay.ts';
import { waitForPlayback } from './player.ts';
import { saveShot } from './shots.ts';

let launched: LaunchedApp;
let page: Page;

const OSU_TEXT = syntheticOsuFile('click.wav');

/** Waits for a playback with the studio open, then goes back to the library. */
async function studioOpensThenLeave(): Promise<void> {
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await page.waitForSelector('.playback[data-studio]');
  // It opens paused, at the start of the video.
  await waitForPlayback(page, (now) => !now.playing && now.time < 100);
  await page.keyboard.press('Space');
  await page.keyboard.press('Escape');
  await page.click('button:has-text("Library")');
  await page.waitForSelector('.library-top');
}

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
}, 120_000);

afterAll(async () => {
  await launched?.close();
});

describe('Open in studio', () => {
  it('is in the menu of a replay in the beatmap’s detail panel', async () => {
    await page.click('#detail [data-replay] [data-action="replay-menu"]');
    await page.waitForSelector('.menu [data-item="open-in-studio"]');
    await saveShot(page, 'library-open-in-studio-menu');
    await page.click('.menu [data-item="open-in-studio"]');
    await studioOpensThenLeave();
  });

  it('is a button in the Replays tab’s panel and in the row’s menu', async () => {
    await page.click('[data-tab="replays"]');
    await page.waitForSelector('#replay-table [data-replay]');
    await page.click('#replay-table [data-replay]');
    await page.waitForSelector('#replay-panel [data-action="open-replay-in-studio"]');
    await saveShot(page, 'library-open-in-studio-panel');
    await page.click('#replay-panel [data-action="open-replay-in-studio"]');
    await studioOpensThenLeave();
    await page.click('[data-tab="replays"]');
    await page.click('#replay-table [data-replay]');
    await page.click('#replay-panel [data-action="replay-menu"]');
    await page.click('.menu [data-item="open-in-studio"]');
    await studioOpensThenLeave();
  });

  it('leaves Play as it was: the playback view, the studio closed', async () => {
    await page.click('[data-tab="replays"]');
    await page.click('#replay-table [data-replay]');
    await page.click('#replay-panel [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    expect(await page.locator('.playback[data-studio]').count()).toBe(0);
  });
});
