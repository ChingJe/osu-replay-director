// A play whose website data has expired while the osu! website cannot be reached: the studio draws
// the same board as before, and an export has it. With nothing kept, an export says what it lacks.
import path from 'node:path';
import type { ExportJob } from '@ord/core';
import { cardClipsOf, elementClipsOf } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { drawnFrameHashes, hashDrawnFrames, runExport } from './export-run.ts';
import {
  LEADERBOARD,
  expiredAnswers,
  fakeOnlineAnswers,
  onlineAsks,
  silenceWebsite,
  takeWebsiteAway,
} from './fake-online.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { pausePlayback, waitForPlayback } from './player.ts';
import { waitForPreview } from './preview-rig.ts';
import { frameRange, openSyntheticReplayStudio, playerJob, quickJob } from './studio-elements.ts';

/** When the expired answers were had, epoch ms. */
const HAD_AT = 1_700_000_000_000;
const NAMES = LEADERBOARD.map(([name]) => name);

let launched: LaunchedApp;
let page: Page;
let before: ExportJob;

/** Waits for the names of the website's players on the playback's leaderboard, sorted. */
async function boardNames(): Promise<string[]> {
  const now = await waitForPlayback(
    page,
    (state) => state.widgets?.leaderboard?.rows.some((row) => !row.live) === true,
  );
  const rows = now.widgets!.leaderboard!.rows.filter((row) => !row.live);
  return rows.map((row) => row.username).sort();
}

async function openAgain(): Promise<void> {
  await page.click('[data-tip="Back to the library"]');
  await page.click('#detail [data-replay] [data-action="play-replay"]');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
}

/** The frames an export of `job` draws of the leaderboard and of the results card. */
async function drawnIn(job: ExportJob, name: string): Promise<{ board: string[]; card: string[] }> {
  const board = elementClipsOf(job.timeline).find((clip) => clip.type === 'leaderboard')!;
  const card = cardClipsOf(job.timeline).find((clip) => clip.scene === 'results')!;
  const frames = async (part: string, from: number): Promise<string[]> => {
    const range = frameRange(from, from + 500);
    const folder = path.join(launched.tempDir, 'out');
    const done = await runExport(page, quickJob(job, folder, `${name}-${part}`, range));
    expect(done.error).toBeNull();
    const hashes = await drawnFrameHashes(page, done);
    expect(hashes.length).toBeGreaterThan(0);
    return hashes;
  };
  return {
    board: await frames('board', board.start + 2000),
    card: await frames('card', card.start + card.duration / 2),
  };
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await hashDrawnFrames(page);
  await page.setViewportSize({ width: 1600, height: 900 });
  await fakeOnlineAnswers(launched, { topPlays: [['Made Up Song', 250]] });
  await openSyntheticReplayStudio(launched);
}, 240_000);

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('a play whose website data has expired, with the website away', () => {
  it('has a board, a player and a job while the website answers', async () => {
    expect(await boardNames()).toEqual([...NAMES].sort());
    before = await playerJob(page);
    expect(before.online).toMatchObject({
      beatmap: { beatmapId: 1 },
      player: { countryCode: 'TW' },
      topPlays: [{ pp: 250 }],
    });
    expect(before.online!.boards[0]!.scores).toHaveLength(NAMES.length);
    expect(await expiredAnswers(launched)).toEqual([]);
  });

  it('draws the same board in the studio when it is opened again', async () => {
    await takeWebsiteAway(launched, HAD_AT);
    await openAgain();
    expect(await boardNames()).toEqual([...NAMES].sort());
    await pausePlayback(page);
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    expect(await boardNames()).toEqual([...NAMES].sort());
    expect(await expiredAnswers(launched)).toEqual(
      expect.arrayContaining(['osuApi.beatmap', 'osuApi.leaderboard', 'osuApi.user']),
    );
  });

  it('exports the same data and the same picture, asking for what has expired again', async () => {
    const asked = (await onlineAsks(launched)).length;
    const job = await playerJob(page);
    expect(job.online).toEqual(before.online);
    expect((await onlineAsks(launched)).slice(asked)).toContain('osuApi.leaderboard');
    expect(await drawnIn(job, 'away')).toEqual(await drawnIn(before, 'fresh'));
    // The picture is of the website's data: without it the frames are others.
    const { online } = job;
    const boards = online!.boards.map((board) => ({ ...board, scores: null }));
    const without: ExportJob = {
      ...job,
      online: { ...online!, player: null, boards, topPlays: null },
    };
    const plain = await drawnIn(without, 'none');
    const drawn = await drawnIn(job, 'again');
    expect(plain.board).not.toEqual(drawn.board);
    expect(plain.card).not.toEqual(drawn.card);
  }, 600_000);

  it('exports without the data while the website is silent and nothing is kept, and says so', async () => {
    const giveUp = await silenceWebsite(launched);
    await openAgain();
    const waits = page.locator('.toast', { hasText: 'Preparing online data…' }).waitFor();
    const told = page
      .locator('.toast', { hasText: 'The player’s data is missing' })
      .filter({ hasText: 'The leaderboard is missing' })
      .waitFor({ timeout: 60_000 });
    const [job] = await Promise.all([playerJob(page), told, waits.then(giveUp)]);
    expect(job.online).toMatchObject({ beatmap: null, player: null, topPlays: null });
    expect(job.online!.boards.map((board) => board.scores)).toEqual([null]);
    const drawn = await drawnIn(job, 'silent');
    expect(drawn.board.length).toBeGreaterThan(0);
  }, 600_000);

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
