// End-to-end check of replays: a synthetic beatmap set and synthetic replays
// are imported through the import dialog; the replay of the set's
// difficulty is listed under it and played to the end, and its final
// judgement counts and max combo must equal the replay's header (which was
// worked out by hand, see `synthetic-replay.ts`). The same replay with
// Flashlight is paused at a few moments for screenshots of the light, the
// same play recorded by lazer is judged by lazer's rules with the same
// counts, and an Autopilot replay is marked as judged approximately. A replay whose
// beatmap is not in the library is listed in the replays tab with the beatmap's MD5 instead.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { osrFile } from '../test-support/osr.ts';
import { answerImportDialog, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTimeline, waitForPlayback } from './player.ts';
import { SYNTHETIC_TIMES, clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import {
  SYNTHETIC_REPLAY_RESULT,
  syntheticBeatmapMd5,
  syntheticLazerReplayFile,
  syntheticReplayFile,
} from './synthetic-replay.ts';

let launched: LaunchedApp;
let page: Page;

const OSU_TEXT = syntheticOsuFile('click.wav');
const MISSING_MD5 = 'f0e1d2c3b4a5968778695a4b3c2d1e0f';
/** Stable's mod bits of Flashlight and Autopilot. */
const FLASHLIGHT = 1024;
const AUTOPILOT = 8192;

/** Goes back to the library and plays the `index`-th replay listed under the beatmap. */
async function openReplay(index: number): Promise<void> {
  await page.keyboard.press('Escape');
  await page.waitForSelector('#detail [data-replay]');
  const rows = page.locator('#detail [data-replay]');
  await rows.nth(index).locator('[data-action="play-replay"]').click();
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1280, height: 720 });
});

afterAll(async () => {
  await launched?.close();
});

describe('replays', () => {
  it('imports a beatmap set and replays, and lists each replay under its difficulty', async () => {
    const picked = path.join(launched.tempDir, 'picked');
    await mkdir(picked, { recursive: true });
    const files = {
      set: path.join(picked, 'Synthetic Artist - Synthetic Song.osz'),
      replay: path.join(picked, 'Synthetic Player - Synthetic Song.osr'),
      lazer: path.join(picked, 'Synthetic Player - Synthetic Song (lazer).osr'),
      flashlight: path.join(picked, 'Synthetic Player - Synthetic Song FL.osr'),
      autopilot: path.join(picked, 'Synthetic Player - Synthetic Song AP.osr'),
      missing: path.join(picked, 'Someone - Another Song [Insane].osr'),
    };
    await writeFile(
      files.set,
      makeZip([
        {
          name: 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu',
          data: OSU_TEXT,
        },
        { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
      ]),
    );
    await writeFile(files.replay, syntheticReplayFile(OSU_TEXT));
    await writeFile(files.lazer, syntheticLazerReplayFile(OSU_TEXT, Date.UTC(2025, 11, 1)));
    await writeFile(
      files.flashlight,
      syntheticReplayFile(OSU_TEXT, { modsBits: FLASHLIGHT, timestamp: Date.UTC(2021, 0, 1) }),
    );
    await writeFile(
      files.autopilot,
      osrFile({
        beatmapMd5: syntheticBeatmapMd5(OSU_TEXT),
        playerName: 'Synthetic Player',
        modsBits: AUTOPILOT,
        timestamp: Date.UTC(2020, 0, 1),
        frames: [{ time: 0, x: 256, y: 192, buttons: 0 }],
      }),
    );
    await writeFile(
      files.missing,
      osrFile({ beatmapMd5: MISSING_MD5, playerName: 'Someone', counts: { n300: 1 } }),
    );

    await answerImportDialog(launched.app, Object.values(files));
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.click('#import-button');
    await page.click('[data-item="import-files"]');
    await page.waitForSelector('#detail [data-replay]');

    const md5 = syntheticBeatmapMd5(OSU_TEXT);
    const listed = await page.$$eval('#detail [data-replay]', (rows) =>
      rows.map((row) => ({
        md5: (row as HTMLElement).dataset.beatmapMd5,
        text: row.textContent,
        counts: (row as HTMLElement).dataset.tip,
      })),
    );
    expect(listed).toHaveLength(4);
    expect(listed.every((row) => row.md5 === md5)).toBe(true);
    // Newest first: the synthetic replay (2026), the lazer one (2025), the FL
    // one (2021), the AP one (2020).
    expect(listed[0]?.text).toContain('Synthetic Player');
    expect(listed[0]?.counts).toBe('3 / 1 / 0 / 1');
    expect(listed[0]?.text).toContain('5x');
    expect(listed[2]?.text).toContain('FL');
    expect(listed[3]?.text).toContain('AP');
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, 'library-replays.png') });

    // The replays tab lists all five, the one without a beatmap with its MD5.
    await page.click('[data-tab="replays"]');
    await page.waitForSelector('#replay-table[data-count="5"]');
    await page.click('#replay-table [data-unknown]');
    const panel = page.locator('#unmatched-replay');
    expect(await panel.locator('[data-field="md5"]').textContent()).toBe(MISSING_MD5);
    expect(await panel.textContent()).toContain('Beatmap missing');
    expect(await panel.locator('[data-field="file"]').textContent()).toBe(
      'Someone - Another Song [Insane].osr',
    );
    expect(await page.$$('#replay-panel [data-action="play-replay"]')).toHaveLength(0);
    await page.screenshot({ path: path.join(screenshotDir, 'library-replays-tab.png') });
    await page.click('[data-tab="beatmaps"]');
  });

  it('plays the replay to the end with the counts and max combo of its header', async () => {
    await page.click('#detail [data-replay] [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    expect(await page.textContent('.playback-title')).toContain('Synthetic Player · NM');
    expect(await page.$$('.playback-notice')).toHaveLength(0);
    await waitForPlayback(page, (state) => state.playing);
    // Key 6 is the fastest speed, 2x.
    await page.keyboard.press('Digit6');
    await waitForPlayback(page, (state) => state.speed === 2);
    await waitForPlayback(page, (state) => state.time > 2600);
    await page.screenshot({ path: path.join(screenshotDir, 'replay-playing.png') });

    const end = await waitForPlayback(
      page,
      (state) => !state.playing && state.time >= state.range.end,
    );
    const { counts, maxCombo } = SYNTHETIC_REPLAY_RESULT;
    expect(end.status).toBe('completed');
    expect(end.counts).toEqual({
      count300: counts.n300,
      count100: counts.n100,
      count50: counts.n50,
      countMiss: counts.miss,
    });
    expect(end.maxCombo).toBe(maxCombo);
  });

  it("plays the lazer replay by lazer's rules to the same counts and max combo", async () => {
    await openReplay(1);
    expect(await page.$$('.playback-notice')).toHaveLength(0);
    await waitForPlayback(page, (state) => state.playing);
    await page.keyboard.press('Digit6');
    const end = await waitForPlayback(
      page,
      (state) => !state.playing && state.time >= state.range.end,
    );
    const { counts, maxCombo } = SYNTHETIC_REPLAY_RESULT;
    expect(end.status).toBe('completed');
    expect(end.counts).toEqual({
      count300: counts.n300,
      count100: counts.n100,
      count50: counts.n50,
      countMiss: counts.miss,
    });
    expect(end.maxCombo).toBe(maxCombo);
  });

  it('shows the light of a Flashlight replay, dimmed on the slider and wide in the break', async () => {
    await openReplay(2);
    expect(await page.textContent('.playback-title')).toContain('Synthetic Player · FL');
    expect(await page.$$('.playback-notice')).toHaveLength(0);
    await waitForPlayback(page, (state) => state.playing);
    await page.keyboard.press('Space');
    const { range } = await waitForPlayback(page, (state) => !state.playing);
    const shots = [
      { time: SYNTHETIC_TIMES.circles + 100, name: 'replay-flashlight.png' },
      { time: SYNTHETIC_TIMES.sliderMiddle, name: 'replay-flashlight-slider.png' },
      { time: 4300, name: 'replay-flashlight-break.png' },
    ];
    for (const { time, name } of shots) {
      await clickTimeline(page, time, range);
      await page.screenshot({ path: path.join(screenshotDir, name) });
    }
  });

  it("marks an Autopilot replay's judgement as approximate", async () => {
    await openReplay(3);
    expect(await page.textContent('.playback-title')).toContain('Synthetic Player · AP');
    expect(
      await page.$$eval('.playback-notice', (items) => items.map((i) => i.textContent)),
    ).toEqual(['AP: approximate']);
  });

  it('fills in a listed replay once its beatmap is imported', async () => {
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    const laterText = OSU_TEXT.replace(/^Title:.*$/m, 'Title:Later Song');
    const picked = path.join(launched.tempDir, 'picked-later');
    await mkdir(picked, { recursive: true });
    const replay = path.join(picked, 'Later Player - Later Song.osr');
    const set = path.join(picked, 'Synthetic Artist - Later Song.osz');
    await writeFile(replay, syntheticReplayFile(laterText));
    await writeFile(
      set,
      makeZip([
        { name: 'Synthetic Artist - Later Song (Test Mapper) [Auto Test].osu', data: laterText },
        { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
      ]),
    );
    const importFiles = (paths: string[]) =>
      page.evaluate((list) => window.ord!.invoke('library.import', { paths: list }), paths);
    expect((await importFiles([replay])).ok).toBe(true);
    await page.click('[data-tab="replays"]');
    await page.waitForSelector('#replay-table[data-count="6"]');
    // The replay's row, marked to tell whether the same element is filled in again.
    const row = `#replay-table [data-beatmap-md5="${syntheticBeatmapMd5(laterText)}"]`;
    await page.$eval(row, (item) => {
      (item as HTMLElement).dataset.marked = '';
    });
    expect(await page.textContent(row)).toContain('(Unknown beatmap)');
    expect((await importFiles([set])).ok).toBe(true);
    await page.waitForFunction(
      (selector) => document.querySelector(selector)?.textContent?.includes('Later Song'),
      row,
    );
    expect(await page.$(`${row}[data-marked]`)).not.toBeNull();
    expect(await page.$(`${row}[data-unknown]`)).toBeNull();
    // Played as it is listed now.
    await page.dblclick(row);
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    expect(await page.textContent('.playback-title')).toContain('Later Song');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#replay-table[data-count="6"]');
    await page.click('[data-tab="beatmaps"]');
  });

  it('goes back to the library and logged no console errors', async () => {
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    expect(launched.consoleErrors).toEqual([]);
  });
});
