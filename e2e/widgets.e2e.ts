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
import { answerImportDialog, launchApp, screenshotDir } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { clickTimeline, waitForPlayback } from './player.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticReplayFile } from './synthetic-replay.ts';

let launched: LaunchedApp;
let page: Page;

const OSU_TEXT = syntheticOsuFile('click.wav');

/** The made-up leaderboard: fictional players and their pp, best first. */
const LEADERBOARD = [
  ['Fake Rival A', 420],
  ['Fake Rival B', 310],
  ['Fake Rival C', 95],
  ['Fake Rival D', 60],
  ['Fake Rival E', 41],
  ['Fake Rival F', 12],
] as const;

/** The made-up pp of the play after `objects` judged objects (and the star rating). */
const PP_PER_OBJECT = 20;

/**
 * Answers the pp channels and the osu! API in the main process with made-up data, and every
 * other channel as before. The pp of the play grows by `PP_PER_OBJECT` per judged object.
 */
async function fakeOnlineAnswers(launchedApp: LaunchedApp): Promise<void> {
  await launchedApp.app.evaluate(
    ({ ipcMain }, { leaderboard, perObject }) => {
      type Handler = (event: unknown, ...args: unknown[]) => unknown;
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
        ._invokeHandlers;
      const original = handlers.get('ord:invoke')!;
      const statistics = {
        great: 100,
        ok: 2,
        meh: 0,
        miss: 1,
        largeTickHit: 0,
        largeTickMiss: 0,
        smallTickHit: 0,
        smallTickMiss: 0,
        sliderTailHit: 0,
      };
      const answer = (channel: string, request: Record<string, unknown>): unknown => {
        switch (channel) {
          case 'pp.difficulty':
            return {
              starRating: 4.56,
              maxCombo: 8,
              ssPp: 160,
              timedStars: [],
              strains: {
                sectionMs: 400,
                startTime: 0,
                skills: { aim: [1, 3, 4, 2, 5, 3, 1, 2, 4, 6, 2, 1], speed: [1, 2, 1, 3] },
              },
              calculatorVersion: 'test',
            };
          case 'pp.play': {
            const snapshots = request.snapshots as { time: number; objects: number }[];
            const points = snapshots.map((snapshot) => ({
              time: snapshot.time,
              starRating: 1 + snapshot.objects * 0.5,
              pp: snapshot.objects * perObject,
            }));
            const last = points.at(-1)?.pp ?? 0;
            return {
              points,
              finalPp: last,
              fcPp: last + 25,
              ssPp: 160,
              calculatorVersion: 'test',
            };
          }
          case 'osuApi.status':
            return {
              state: 'connected',
              clientId: 1,
              requestsLastMinute: 0,
              requestsPerMinute: 30,
              keychain: 'test',
              checkedAt: 0,
            };
          case 'osuApi.beatmap':
            return { beatmapId: 1, beatmapsetId: 1, status: 'ranked' };
          case 'osuApi.leaderboard':
            return {
              beatmapId: 1,
              mods: [],
              fetchedAt: 0,
              scores: leaderboard.map(([username, pp], index) => ({
                scoreId: index + 1,
                legacyScoreId: null,
                user: { userId: index + 1, username, countryCode: 'NZ' },
                beatmapId: 1,
                mods: [],
                statistics,
                maxCombo: 8,
                accuracy: 0.98,
                rank: 'S',
                pp,
                totalScore: 1_000_000 - index * 1000,
                legacyTotalScore: null,
                endedAt: 0,
                passed: true,
                hasReplay: false,
              })),
            };
          case 'osuApi.user':
            return {
              userId: 99,
              username: request.username,
              countryCode: 'TW',
              globalRank: 1284,
              countryRank: 84,
              pp: 5000,
              accuracy: 0.98,
              playCount: 1,
              playTimeSeconds: 1,
              level: 100,
              badges: 0,
              monthlyPlayCounts: [],
              hasAvatar: false,
              fetchedAt: 0,
            };
          default:
            return undefined;
        }
      };
      handlers.set('ord:invoke', (event, channel, request) => {
        const value = answer(String(channel), (request ?? {}) as Record<string, unknown>);
        return value === undefined ? original(event, channel, request) : { ok: true, value };
      });
    },
    { leaderboard: LEADERBOARD, perObject: PP_PER_OBJECT },
  );
}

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
  await canvas.screenshot({ path: path.join(screenshotDir, `${name}.png`) });
  if (!cuts) return;
  const box = await canvas.boundingBox();
  if (!box) throw new Error('The playback canvas is not visible.');
  const scale = box.width / 1920;
  for (const [widget, rect] of Object.entries(WIDGET_CUTS)) {
    const x = Math.max(0, rect.x - CUT_MARGIN);
    const y = Math.max(0, rect.y - CUT_MARGIN);
    await page.screenshot({
      path: path.join(screenshotDir, `${name}-${widget}.png`),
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
    await mkdir(screenshotDir, { recursive: true });
    for (const time of [2300, 1200]) {
      await clickTimeline(page, time, range);
      const state = await waitForPlayback(page, (snapshot) => !snapshot.playing);
      const widgets = state.widgets!;
      expect(widgets.time).toBe(state.time);
      // Every judged object adds its made-up pp.
      expect(widgets.pp.current).toBe(state.judged * PP_PER_OBJECT);
      expect(widgets.pp.ss).toBe(160);
      const board = widgets.leaderboard!;
      const live = board.rows.find((row) => row.live)!;
      expect(live.username).toBe('Synthetic Player');
      // Below every made-up score with at least the play's pp.
      const above = LEADERBOARD.filter(([, pp]) => pp >= state.judged * PP_PER_OBJECT).length;
      expect(board.liveRank).toBe(above + 1);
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
