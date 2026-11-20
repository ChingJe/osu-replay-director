// End-to-end check of the information widgets: the synthetic replay is played with the pp
// channels and the osu! API answered by made-up data in the main process (the real ones need
// the .NET helper and the user's API key), and the widgets must show what those answers give
// at a time, also after moving there. Screenshots of the frame at 1920x1080 and 1280x720, and
// of each widget shown by default cut out of it, are kept for comparing with the design. The
// names and numbers of the leaderboard are fictional.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { LEADERBOARD, PP_PER_OBJECT, fakeOnlineAnswers } from './fake-online.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTimeline, waitForPlayback } from './player.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticReplayFile } from './synthetic-replay.ts';
import { saveShot } from './shots.ts';

let launched: LaunchedApp;
let page: Page;

const OSU_TEXT = syntheticOsuFile('click.wav');

/** The default widgets' rectangles in the 1920x1080 frame, for the cut-outs. */
const WIDGET_CUTS = {
  pp: { x: 1710, y: 134, width: 190, height: 62 },
  progress: { x: 24, y: 78, width: 340, height: 28 },
  'player-info': { x: 24, y: 126, width: 300, height: 72 },
  leaderboard: { x: 24, y: 290, width: 280, height: 216 },
} as const;

const CUT_MARGIN = 12;

async function screenshotFrame(name: string, cuts: boolean): Promise<void> {
  const canvas = page.locator('canvas.game-canvas');
  await saveShot(canvas, name);
  if (!cuts) return;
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
  await page.setViewportSize({ width: 1920, height: 1080 });
  await fakeOnlineAnswers(launched);
});

afterAll(async () => {
  await launched?.close();
});

describe('the information widgets', () => {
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
    await page.waitForSelector('#beatmap-sets[data-count="1"]');
    await page.waitForSelector('#detail [data-replay]');
  });

  it('shows the pp, the leaderboard and the progress of the play', async () => {
    await page.click('#detail [data-replay] [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    const playing = await waitForPlayback(
      page,
      (state) => state.widgets !== null && state.time >= 2300,
    );
    expect(playing.widgets!.leaderboard).not.toBeNull();
    await page.keyboard.press('Space');
    const { range } = await waitForPlayback(page, (state) => !state.playing);
    for (const time of [2300, 1200]) {
      await clickTimeline(page, time, range);
      const state = await waitForPlayback(page, (snapshot) => !snapshot.playing);
      const widgets = state.widgets!;
      expect(widgets.time).toBe(state.time);
      // Every judged object adds its made-up pp.
      expect(widgets.pp.current).toBe(state.judged * PP_PER_OBJECT);
      expect(widgets.pp.ss).toBe(160);
      // The made-up FC pp starts at the SS pp and falls by 2 with each judged object (up to 8).
      expect(widgets.pp.fcNow).toBe(160 - 2 * Math.min(state.judged, 8));
      const board = widgets.leaderboard!;
      const live = board.rows.find((row) => row.live)!;
      expect(live.username).toBe('Synthetic Player');
      // The board ranks by score (its default): below every made-up score at least the play's.
      const above = board.rows.filter((row) => !row.live && row.score >= live.score).length;
      expect(board.liveRank).toBe(above + 1);
      expect(board.rows.filter((row) => !row.live)).toHaveLength(LEADERBOARD.length);
      expect(widgets.progress.intro).toBe(false);
      expect(widgets.progress.fraction).toBeGreaterThan(0);
      expect(widgets.progress.fraction).toBeLessThan(1);
    }
    await clickTimeline(page, 2300, range);
    await screenshotFrame('widgets-1080p', true);
  });

  it('draws the same at 1280x720', async () => {
    await page.setViewportSize({ width: 1280, height: 720 });
    const { range } = await waitForPlayback(page, (state) => !state.playing);
    await clickTimeline(page, 2300, range);
    await screenshotFrame('widgets-720p', false);
    await page.setViewportSize({ width: 1920, height: 1080 });
  });

  it('logged no console errors', async () => {
    await page.keyboard.press('Escape');
    await page.waitForSelector('#beatmap-sets[data-state="ready"]');
    expect(launched.consoleErrors).toEqual([]);
  });
});
