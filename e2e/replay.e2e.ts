// End-to-end check of replays: a synthetic beatmap set and synthetic replays
// are imported through the import dialog; the replay of the set's
// difficulty is listed under it and played to the end, and its final
// judgement counts and max combo must equal the replay's header (which was
// worked out by hand, see `synthetic-replay.ts`). A replay whose beatmap is
// not in the library is listed with the beatmap's MD5 instead.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { osrFile } from '../test-support/osr.ts';
import { answerImportDialog, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import {
  SYNTHETIC_REPLAY_RESULT,
  syntheticBeatmapMd5,
  syntheticReplayFile,
} from './synthetic-replay.ts';

let launched: LaunchedApp;
let page: Page;

type Snapshot = NonNullable<ReturnType<NonNullable<Window['__ordTest']>['playback']>>;

const OSU_TEXT = syntheticOsuFile('click.wav');
const MISSING_MD5 = 'f0e1d2c3b4a5968778695a4b3c2d1e0f';
/** Stable's mod bit of Hard Rock. */
const HARD_ROCK = 16;

function snapshot(): Promise<Snapshot | null> {
  return page.evaluate(() => window.__ordTest?.playback() ?? null);
}

async function waitForPlayback(
  done: (state: Snapshot) => boolean,
  timeout = 60_000,
): Promise<Snapshot> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const state = await snapshot();
    if (state && done(state)) return state;
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for the playback: ${JSON.stringify(state)}`);
    }
    await page.waitForTimeout(100);
  }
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
      hardRock: path.join(picked, 'Synthetic Player - Synthetic Song HR.osr'),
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
    await writeFile(
      files.hardRock,
      osrFile({
        beatmapMd5: syntheticBeatmapMd5(OSU_TEXT),
        playerName: 'Synthetic Player',
        modsBits: HARD_ROCK,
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
    await page.waitForSelector('#beatmap-sets[data-count="1"] [data-replay]');
    await page.waitForSelector('#unmatched-replays');

    const md5 = syntheticBeatmapMd5(OSU_TEXT);
    const listed = await page.$$eval('.library-set:not(.library-unmatched) [data-replay]', (rows) =>
      rows.map((row) => ({
        md5: (row as HTMLElement).dataset.beatmapMd5,
        text: row.textContent,
      })),
    );
    expect(listed).toHaveLength(2);
    expect(listed.every((row) => row.md5 === md5)).toBe(true);
    // Newest first: the synthetic replay (2026), then the HR one (2020).
    expect(listed[0]?.text).toContain('Synthetic Player');
    expect(listed[0]?.text).toContain('3 / 1 / 0 / 1');
    expect(listed[0]?.text).toContain('5x');
    expect(listed[1]?.text).toContain('HR');

    const unmatched = await page.$$eval('#unmatched-replays [data-replay]', (rows) =>
      rows.map((row) => ({
        md5: row.querySelector('[data-field="md5"]')?.textContent,
        text: row.textContent,
      })),
    );
    expect(unmatched).toHaveLength(1);
    expect(unmatched[0]?.md5).toBe(MISSING_MD5);
    expect(unmatched[0]?.text).toContain('Beatmap missing');
    expect(unmatched[0]?.text).toContain('Someone - Another Song [Insane].osr');
    expect(await page.$$('#unmatched-replays [data-action="play-replay"]')).toHaveLength(0);
    await mkdir(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, 'library-replays.png') });
  });

  it('plays the replay to the end with the counts and max combo of its header', async () => {
    await page.click('[data-replay] [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    expect(await page.textContent('.playback-title')).toContain('Synthetic Player · NM');
    expect(await page.$$('.playback-notice')).toHaveLength(0);
    await waitForPlayback((state) => state.playing);
    // Key 6 is the fastest speed, 2x.
    await page.keyboard.press('Digit6');
    await waitForPlayback((state) => state.speed === 2);
    await waitForPlayback((state) => state.time > 2600);
    await page.screenshot({ path: path.join(screenshotDir, 'replay-playing.png') });

    const end = await waitForPlayback((state) => !state.playing && state.time >= state.range.end);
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

  it('marks a replay with mods whose judgement is not supported yet', async () => {
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"] [data-replay]');
    const rows = page.locator('.library-set:not(.library-unmatched) [data-replay]');
    await rows.nth(1).locator('[data-action="play-replay"]').click();
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    expect(await page.textContent('.playback-title')).toContain('Synthetic Player · HR');
    expect(
      await page.$$eval('.playback-notice', (items) => items.map((i) => i.textContent)),
    ).toEqual(['HR: judgement later']);
  });

  it('goes back to the library and logged no console errors', async () => {
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    expect(launched.consoleErrors).toEqual([]);
  });
});
