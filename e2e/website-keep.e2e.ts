// A project that keeps its website data: the same data and picture after the website's values
// changed, a restart and with the website away; `Update now` replaces it, all or nothing; a new
// mods filter is asked once; and each version of the project has its own.
import path from 'node:path';
import type { ExportJob } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { solidPng } from '../test-support/images.ts';
import { drawnFrameHashes, hashDrawnFrames, runExport } from './export-run.ts';
import {
  LEADERBOARD,
  PLAYER_ID,
  avatarAddress,
  bringWebsiteBack,
  fakeImageHost,
  fakeOnlineAnswers,
  leaderboardAsks,
  onlineAsks,
  takeWebsiteAway,
} from './fake-online.ts';
import type { FakeFilteredBoards } from './fake-online.ts';
import { launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { pausePlayback } from './player.ts';
import { savedProjectWhen } from './saved.ts';
import type { SavedProject } from './saved.ts';
import { saveShot as shot } from './shots.ts';
import {
  clickClip,
  frameRange,
  openSyntheticReplayStudio,
  playerJob,
  quickJob,
} from './studio-elements.ts';
import { setInspectorWidth } from './theme-section.ts';

const SWITCH = '[data-switch="project-keepWebsite"]';
const UPDATE = '[data-studio="website-update"]';
const NAME = '[data-studio="project-name"]';
const BOARDS: FakeFilteredBoards = { DT: [['Fake DT Rival', 200]] };
const WEBSITE_READS = /^osuApi\.(beatmap|leaderboard|user|userBest)$/;
/** When the expired answers were had, epoch ms. */
const HAD_AT = 1_700_000_000_000;

interface Website {
  players: readonly (readonly [string, number])[];
  topPlays: readonly (readonly [string, number])[];
}
const FIRST: Website = { players: LEADERBOARD, topPlays: [['Made Up Song', 250]] };
/** What the website answers later: another player at the top, another best score. */
const LATER: Website = {
  players: [['Fake Newcomer', 999], ...LEADERBOARD],
  topPlays: [['Another Made Up Song', 300]],
};
const PICTURES = Object.fromEntries(
  [...LATER.players.map((_, index) => index + 1), PLAYER_ID].map((userId) => [
    avatarAddress(userId),
    solidPng(64, 64, [userId % 256, 120, 200, 255]),
  ]),
);

let launched: LaunchedApp;
let page: Page;
let imageRequests: () => Promise<string[]>;
let kept: ExportJob;
let drawn: string[];

const serve = (website: Website): Promise<void> =>
  fakeOnlineAnswers(launched, { avatars: true, boards: BOARDS, ...website });

interface Kept {
  boards: unknown[];
  topPlays: { value: { pp: number }[] };
}

const keptOf = ({ project }: SavedProject): Kept | undefined =>
  (project as { website?: Kept }).website;

const bestPp = (saved: SavedProject): number => keptOf(saved)!.topPlays.value[0]!.pp;

const names = (job: ExportJob): string[] =>
  job.online!.boards[0]!.scores!.map((score) => score.user.username);

/** The frames an export of `job` draws of the leaderboard. */
async function boardFrames(job: ExportJob, name: string): Promise<string[]> {
  const board = elementClipsOf(job.timeline).find((clip) => clip.type === 'leaderboard')!;
  const range = frameRange(board.start + 2000, board.start + 2500);
  const folder = path.join(launched.tempDir, 'out');
  const done = await runExport(page, quickJob(job, folder, name, range));
  expect(done.error).toBeNull();
  const hashes = await drawnFrameHashes(page, done);
  expect(hashes.length).toBeGreaterThan(0);
  return hashes;
}

/** The place on the board that the thumbnail and the texts for YouTube are filled with. */
async function thumbnailRank(): Promise<string> {
  const row = page.locator('[data-thumb-manual="rank"]');
  await page.click('[data-segmented="studio-workspace"] [data-value="thumbnail"]');
  await page.click('.thumb-insp [data-tab="data"]');
  await expect.poll(() => row.getAttribute('placeholder')).toMatch(/\d/);
  const rank = (await row.getAttribute('placeholder'))!;
  await page.click('[data-segmented="studio-workspace"] [data-value="video"]');
  return rank;
}

async function openStudioAgain(): Promise<void> {
  await page.waitForSelector('#detail [data-replay]');
  await page.click('#detail [data-replay] [data-action="play-replay"]');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await pausePlayback(page);
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]');
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await hashDrawnFrames(page);
  await page.setViewportSize({ width: 1600, height: 900 });
  await fakeImageHost(launched, PICTURES);
  await serve(FIRST);
  await openSyntheticReplayStudio(launched);
}, 240_000);

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('a project that keeps its website data', () => {
  it('takes the data of the play into the project, in one step', async () => {
    await page.waitForSelector(`${SWITCH}:not([disabled])`);
    expect(await page.locator(UPDATE).count()).toBe(0);
    await shot(page, 'keep-off');
    await page.click(SWITCH);
    await page.waitForSelector(UPDATE);
    await page.keyboard.press('Control+KeyZ');
    await page.waitForSelector(UPDATE, { state: 'detached' });
    await page.keyboard.press('Control+KeyY');
    await page.waitForSelector(UPDATE);
    await savedProjectWhen(page, (saved) => keptOf(saved) !== undefined);
    await shot(page, 'keep-on');
    await setInspectorWidth(page, 248);
    await shot(page, 'keep-on-narrow');
    await setInspectorWidth(page, 300);
    kept = await playerJob(page);
    expect(names(kept)).toEqual(LEADERBOARD.map(([name]) => name));
    expect(kept.online!.avatars.length).toBeGreaterThan(0);
    drawn = await boardFrames(kept, 'kept');
  }, 600_000);

  it('draws the same after the website changed, a restart and with the website away', async () => {
    launched = await launched.restart();
    page = launched.page;
    await page.setViewportSize({ width: 1600, height: 900 });
    await hashDrawnFrames(page);
    imageRequests = await fakeImageHost(launched, PICTURES);
    await serve(LATER);
    await takeWebsiteAway(launched, HAD_AT);
    await openStudioAgain();
    await page.waitForSelector(UPDATE);
    const job = await playerJob(page);
    expect(job.online).toEqual(kept.online);
    expect(await boardFrames(job, 'away')).toEqual(drawn);
    expect((await onlineAsks(launched)).filter((channel) => WEBSITE_READS.test(channel))).toEqual(
      [],
    );
    expect(await imageRequests()).toEqual([]);
    expect(await page.locator('[data-studio="website-mark"]').isHidden()).toBe(true);
  }, 600_000);

  it('changes nothing with Update now while the website is away, and says so', async () => {
    await page.click(UPDATE);
    await page.waitForSelector('.toast:has-text("The website data was not updated")');
    await shot(page, 'keep-not-updated');
    expect((await playerJob(page)).online).toEqual(kept.online);
  });

  it('replaces all of it with Update now once the website answers, in one step', async () => {
    await bringWebsiteBack(launched);
    const rank = await thumbnailRank();
    await page.click(UPDATE);
    await page.waitForSelector('.toast:has-text("Website data updated.")');
    await shot(page, 'keep-updated');
    await expect.poll(thumbnailRank).not.toBe(rank);
    const job = await playerJob(page);
    expect(names(job)).toEqual(LATER.players.map(([name]) => name));
    expect(job.online!.topPlays).toMatchObject([{ pp: 300 }]);
    await page.keyboard.press('Control+KeyZ');
    expect((await playerJob(page)).online).toEqual(kept.online);
    await expect.poll(thumbnailRank).toBe(rank);
    await page.keyboard.press('Control+KeyY');
    expect((await playerJob(page)).online).toEqual(job.online);
  });

  it('asks a new mods filter once', async () => {
    const saved = await savedProjectWhen(page, () => true);
    const board = elementClipsOf(saved.project.timeline).find((c) => c.type === 'leaderboard')!;
    await clickClip(page, board.id);
    await page.click('[data-segmented="leaderboard-mods-mode"] [data-value="custom"]');
    await page.click('[data-studio="leaderboard-mods"] [data-mod="DT"]');
    await page.click('[data-studio="leaderboard-add"]');
    await savedProjectWhen(page, (now) => keptOf(now)!.boards.length > 1);
    const asked = await leaderboardAsks(launched);
    expect(asked).toContain('DT');
    expect(new Set(asked).size).toBe(asked.length);
    await page.click('[data-tip="Back to the library"]');
    await openStudioAgain();
    await playerJob(page);
    expect(await leaderboardAsks(launched)).toEqual(asked);
  });

  it('gives each version of the project its own data', async () => {
    const first = (await playerJob(page)).online;
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+Shift+KeyS');
    await page.waitForSelector('dialog[data-dialog="version-name"]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('dialog[data-dialog="version-name"]', { state: 'detached' });
    await serve(FIRST);
    await page.click(UPDATE);
    await savedProjectWhen(page, (now) => bestPp(now) === FIRST.topPlays[0]![1]);
    expect((await playerJob(page)).online).not.toEqual(first);
    await page.click(NAME);
    await page.click('.version-menu [data-version][aria-selected="false"]');
    await page.waitForSelector('.version-menu', { state: 'detached' });
    await page.waitForSelector('.playback[data-studio]');
    await savedProjectWhen(page, (now) => bestPp(now) === LATER.topPlays[0]![1]);
    expect((await playerJob(page)).online).toEqual(first);
  });

  it('logged no console errors', () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});
