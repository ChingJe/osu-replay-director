// End-to-end check of the HUD widgets: the synthetic replay (see
// `synthetic-replay.ts`) is played and paused at a few moments, where the
// key overlay, the judgement counts and the unstable rate must show what
// its frames give by hand; after moving the playhead back they must show
// the same again. Screenshots of the playback, and of each widget cut out
// of it, are kept for comparing with the layout editor's design.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTimeline, waitForPlayback } from './player.ts';
import type { PlaybackSnapshot } from './player.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { SYNTHETIC_REPLAY_RESULT, syntheticReplayFile } from './synthetic-replay.ts';
import { saveShot } from './shots.ts';

let launched: LaunchedApp;
let page: Page;

const OSU_TEXT = syntheticOsuFile('click.wav');

/**
 * What the widgets show, worked out by hand from the replay's frames. The
 * first circle is hit with K1 at its time (error 0), the second is missed,
 * the third is hit with K2 70 ms late (a 100 at OD 6), and Auto's frames hit
 * the slider's head at its time. Counting starts when the first object appears,
 * before the first press, so every press counts.
 */
const EXPECTED = {
  afterFirstCircle: {
    time: 1200,
    hud: {
      unstableRate: 0,
      marks: 1,
      judgements: { count300: 1, count100: 0, count50: 0, countMiss: 0 },
      keys: {
        labels: ['K1', 'K2'],
        down: [false, false],
        counts: [1, 0],
        pressed: [true, false],
        other: { down: [false, false], counts: [0, 0], pressed: [false, false] },
      },
    },
  },
  afterThirdCircle: {
    time: 2300,
    hud: {
      // Errors 0 and 70: a deviation of 35.
      unstableRate: 350,
      marks: 2,
      judgements: { count300: 1, count100: 1, count50: 0, countMiss: 1 },
      keys: {
        labels: ['K1', 'K2'],
        down: [false, false],
        counts: [1, 1],
        pressed: [true, true],
        other: { down: [false, false], counts: [0, 0], pressed: [false, false] },
      },
    },
  },
} as const;

/** Errors 0, 70 and 0: ten times the deviation, sqrt(4900 / 3 - (70 / 3)^2). */
const FINAL_UNSTABLE_RATE = 10 * Math.sqrt(4900 / 3 - (70 / 3) ** 2);

/** The widgets' rectangles in the 1920x1080 frame, for the cut-outs. */
const WIDGET_CUTS = {
  keys: { x: 1832, y: 380, width: 72, height: 160 },
  'hit-error': { x: 760, y: 1018, width: 400, height: 44 },
  judgements: { x: 1590, y: 394, width: 200, height: 132 },
} as const;

/** A margin around each cut-out, in frame pixels, so that shadows are included. */
const CUT_MARGIN = 12;

function widgetsOf(state: PlaybackSnapshot): PlaybackSnapshot['hud'] {
  return state.hud;
}

async function screenshotFrame(name: string): Promise<void> {
  const canvas = page.locator('canvas.game-canvas');
  await saveShot(canvas, name);
  const box = await canvas.boundingBox();
  if (!box) throw new Error('The playback canvas is not visible.');
  const scale = box.width / 1920;
  for (const [widget, rect] of Object.entries(WIDGET_CUTS)) {
    const x = Math.max(0, rect.x - CUT_MARGIN);
    const y = Math.max(0, rect.y - CUT_MARGIN);
    await saveShot(page, `${name}-${widget}`, {
      clip: {
        x: box.x + x * scale,
        y: box.y + y * scale,
        width: Math.min(1920 - x, rect.width + 2 * CUT_MARGIN) * scale,
        height: Math.min(1080 - y, rect.height + 2 * CUT_MARGIN) * scale,
      },
    });
  }
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  // The largest the virtual screen allows: the frame is shown large.
  await page.setViewportSize({ width: 1920, height: 1080 });
});

afterAll(async () => {
  await launched?.close();
});

describe('the HUD widgets', () => {
  it('imports the synthetic set and its replay', async () => {
    const picked = path.join(launched.tempDir, 'picked');
    await mkdir(picked, { recursive: true });
    const set = path.join(picked, 'Synthetic Artist - Synthetic Song.osz');
    const replay = path.join(picked, 'Synthetic Player - Synthetic Song.osr');
    await writeFile(
      set,
      makeZip([
        {
          name: 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu',
          data: OSU_TEXT,
        },
        { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
      ]),
    );
    await writeFile(replay, syntheticReplayFile(OSU_TEXT));
    await answerImportDialog(launched.app, [set, replay]);
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    await page.click('#import-button');
    await page.click('[data-item="import-files"]');
    await page.waitForSelector('#detail [data-replay]');
  });

  it('shows the counts of the engine while the replay plays', async () => {
    await page.click('#detail [data-replay] [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    for (const time of [1200, 2300, 3200]) {
      const state = await waitForPlayback(page, (snapshot) => snapshot.time >= time);
      expect(state.hud.judgements).toEqual(state.counts);
      expect(state.hud.keys.labels).toEqual(['K1', 'K2']);
    }
    await page.keyboard.press('Space');
    await waitForPlayback(page, (state) => !state.playing);
  });

  it('shows the values of a time after moving there, also backwards', async () => {
    const { range } = await waitForPlayback(page, (state) => !state.playing);
    for (const expected of [EXPECTED.afterThirdCircle, EXPECTED.afterFirstCircle]) {
      await clickTimeline(page, expected.time, range);
      const state = await waitForPlayback(page, (snapshot) => !snapshot.playing);
      // The timeline lands within a few ms of the time asked for.
      expect(Math.abs(state.time - expected.time)).toBeLessThan(60);
      expect(widgetsOf(state)).toEqual(expected.hud);
    }
    await clickTimeline(page, EXPECTED.afterThirdCircle.time, range);
    await screenshotFrame('hud-replay');
    // K1 is held from 1000 to 1040 ms.
    await clickTimeline(page, 1020, range);
    const held = await waitForPlayback(page, (snapshot) => !snapshot.playing);
    const down = held.time >= 1000 && held.time < 1040;
    expect(held.hud.keys.down).toEqual([down, false]);
    expect(held.hud.keys.counts).toEqual(held.time >= 1000 ? [1, 0] : [0, 0]);
    await screenshotFrame('hud-replay-key-held');
  });

  it('ends with the counts of the replay and the unstable rate of its hits', async () => {
    await page.keyboard.press('Space');
    await page.keyboard.press('Digit6');
    const end = await waitForPlayback(
      page,
      (state) => !state.playing && state.time >= state.range.end,
    );
    const { counts } = SYNTHETIC_REPLAY_RESULT;
    expect(end.hud.judgements).toEqual({
      count300: counts.n300,
      count100: counts.n100,
      count50: counts.n50,
      countMiss: counts.miss,
    });
    expect(end.hud.unstableRate).toBeCloseTo(FINAL_UNSTABLE_RATE, 6);
    expect(end.hud.keys.labels).toEqual(['K1', 'K2']);
    expect(end.hud.keys.down).toEqual([false, false]);
    await screenshotFrame('hud-replay-end');
  });

  it('logged no console errors', async () => {
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    expect(launched.consoleErrors).toEqual([]);
  });
});
