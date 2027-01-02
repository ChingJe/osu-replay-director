// The website data a project keeps, in its `.ordproject` file: ticked, the project drawn on a
// computer with an empty library and no website is the same; unticked, the file has no player of
// a leaderboard in it.
import path from 'node:path';
import { newProjectId } from '@ord/core';
import type { ExportJob } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { openZip, readDirectory, readEntryBytes } from '../packages/server/src/fs/zip.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { solidPng } from '../test-support/images.ts';
import { drawnFrameHashes, hashDrawnFrames, runExport } from './export-run.ts';
import {
  LEADERBOARD,
  PLAYER_ID,
  avatarAddress,
  fakeImageHost,
  fakeOnlineAnswers,
  onlineAsks,
  takeWebsiteAway,
} from './fake-online.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { pausePlayback } from './player.ts';
import { savedProjectWhen } from './saved.ts';
import { leaveToLibrary } from './screen-report.ts';
import { saveShot as shot } from './shots.ts';
import { frameRange, openSyntheticReplayStudio, playerJob, quickJob } from './studio-elements.ts';

const SWITCH = '[data-switch="project-keepWebsite"]';
const UPDATE = '[data-studio="website-update"]';
const ONE = 'dialog[data-dialog="export-project"]';
const SEVERAL = 'dialog[data-dialog="export-projects"]';
const LIST = '#project-list';
const WEBSITE_READS = /^osuApi\.(beatmap|leaderboard|user|userBest)$/;
/** When the expired answers of the second computer were had, epoch ms. */
const HAD_AT = 1_700_000_000_000;

const PICTURES = Object.fromEntries(
  [...LEADERBOARD.map((_, index) => index + 1), PLAYER_ID].map((userId) => [
    avatarAddress(userId),
    solidPng(64, 64, [userId % 256, 120, 200, 255]),
  ]),
);

let first: LaunchedApp;
let second: LaunchedApp | undefined;
let kept: ExportJob;
let drawn: string[];
let withData: string;
let withoutData: string;

/** The frames an export of `job` draws of the leaderboard. */
async function boardFrames(app: LaunchedApp, job: ExportJob): Promise<string[]> {
  const board = elementClipsOf(job.timeline).find((clip) => clip.type === 'leaderboard')!;
  const range = frameRange(board.start + 2000, board.start + 2500);
  const folder = path.join(app.tempDir, 'out');
  const done = await runExport(app.page, quickJob(job, folder, 'board', range));
  expect(done.error).toBeNull();
  const hashes = await drawnFrameHashes(app.page, done);
  expect(hashes.length).toBeGreaterThan(0);
  return hashes;
}

async function projectsTab(page: Page): Promise<void> {
  if ((await page.locator('.library-top').count()) === 0) await leaveToLibrary(page);
  await page.click('.tabs [data-tab="projects"]');
  await page.waitForSelector(`${LIST}[data-state="ready"]`);
}

/** Exports the one project of the list to `file`, with its beatmap set. */
async function exportTo(file: string, website: boolean): Promise<void> {
  const { app, page } = first;
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = (async () => ({
      canceled: false,
      filePath,
    })) as typeof dialog.showSaveDialog;
  }, file);
  await page.click(`${LIST} [data-action="project-menu"]`);
  await page.click('.menu [data-item="export-project"]');
  await page.waitForSelector(ONE);
  expect(await page.isChecked('[data-pack-website]')).toBe(true);
  expect(await page.textContent(ONE)).toMatch(/Website data of \d{1,2} \w{3} \d{4}/);
  // What a row says of itself is all there to read, on as many lines as it takes.
  const cut = await page
    .locator(`${ONE} .pack-row small`)
    .evaluateAll((notes) => notes.filter((note) => note.scrollWidth > note.clientWidth).length);
  expect(cut).toBe(0);
  await page.check('[data-field="include-beatmap-set"]');
  if (website) await shot(page, 'website-export-one', { stable: [ONE] });
  else await page.uncheck('[data-pack-website]');
  await page.click(`${ONE} [data-action="export"]`);
  await page.waitForSelector(ONE, { state: 'detached' });
}

/** Every entry of the archive `file`, unpacked, as one buffer. */
async function unpacked(file: string): Promise<{ names: string[]; bytes: Buffer }> {
  const zip = await openZip(file);
  const refused = (problem: string): never => {
    throw new Error(problem);
  };
  try {
    const { byName } = await readDirectory(zip, 100, refused);
    const contents: Buffer[] = [];
    for (const entry of byName.values()) {
      contents.push(await readEntryBytes(zip, entry, 64 * 1024 * 1024, refused));
    }
    return { names: [...byName.keys()], bytes: Buffer.concat(contents) };
  } finally {
    zip.close();
  }
}

beforeAll(async () => {
  first = await launchApp();
  await hashDrawnFrames(first.page);
  await first.page.setViewportSize({ width: 1600, height: 900 });
  await fakeImageHost(first, PICTURES);
  await fakeOnlineAnswers(first, { avatars: true });
  await openSyntheticReplayStudio(first);
  withData = path.join(first.tempDir, 'with.ordproject');
  withoutData = path.join(first.tempDir, 'without.ordproject');
}, 240_000);

afterAll(async () => {
  await second?.close();
  await first?.close();
});

describeWithFfmpeg('the website data of a project, in its file', () => {
  it('is kept in the project first', async () => {
    const { page } = first;
    await page.waitForSelector(`${SWITCH}:not([disabled])`);
    await page.click(SWITCH);
    await page.waitForSelector(UPDATE);
    await savedProjectWhen(page, (saved) => 'website' in saved.project);
    kept = await playerJob(page);
    expect(kept.online!.avatars.length).toBeGreaterThan(0);
    drawn = await boardFrames(first, kept);
  }, 600_000);

  it('is a row of the export dialog, ticked, and goes into the file or stays out', async () => {
    await projectsTab(first.page);
    await exportTo(withData, true);
    await exportTo(withoutData, false);

    const taken = await unpacked(withData);
    expect(taken.names.filter((name) => name.startsWith('website/')).length).toBeGreaterThan(0);
    expect(taken.bytes.includes(LEADERBOARD[0]![0])).toBe(true);

    const left = await unpacked(withoutData);
    expect(left.names.filter((name) => name.startsWith('website/'))).toEqual([]);
    for (const [name] of LEADERBOARD) expect(left.bytes.includes(name), name).toBe(false);
    expect(left.bytes.includes('https://a.ppy.sh/')).toBe(false);
    for (const { sha256 } of kept.online!.avatars) {
      expect(left.bytes.includes(sha256), sha256).toBe(false);
    }
  }, 600_000);

  it('is one row for all when several projects are exported', async () => {
    const { page } = first;
    const [project] = await invoke(page, 'projects.list', {});
    await invoke(page, 'projects.duplicate', {
      id: project!.id,
      name: 'Second cut',
      copyId: newProjectId(),
    });
    await page.waitForSelector(`${LIST}[data-count="2"]`);
    await page.click('input[data-project-all]');
    await page.click('[data-action="export-selected"]');
    await page.waitForSelector(`${SEVERAL} [data-action="export"]:not([disabled])`);
    expect(await page.isChecked(`${SEVERAL} [data-take="website"]`)).toBe(true);
    expect(await page.locator(`${SEVERAL} [data-take="website"]`).count()).toBe(1);
    await shot(page, 'website-export-several', { stable: [SEVERAL] });
    await page.keyboard.press('Escape');
    await page.waitForSelector(SEVERAL, { state: 'detached' });
  });

  it('draws the same from the file, with an empty library and no website', async () => {
    second = await launchApp();
    const { app, page } = second;
    await hashDrawnFrames(page);
    await page.setViewportSize({ width: 1600, height: 900 });
    const imageRequests = await fakeImageHost(second, {});
    // Other players than the kept ones, so that reading the website would show.
    await fakeOnlineAnswers(second, { avatars: true, players: [['Fake Newcomer', 999]] });
    await takeWebsiteAway(second, HAD_AT);
    await answerImportDialog(app, [withData]);
    await projectsTab(page);
    await page.click('[data-action="import-project"]');
    await page.click('dialog[data-dialog="import-project"] [data-action="import"]');
    await page.waitForSelector(`${LIST}[data-count="1"]`);
    await page.click(`${LIST} [data-action="open-project"]`);
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await pausePlayback(page);
    if ((await page.locator('.playback[data-studio]').count()) === 0) {
      await page.keyboard.press('KeyE');
    }
    await page.waitForSelector(UPDATE);
    const job = await playerJob(page);
    expect(job.online).toEqual(kept.online);
    expect(await boardFrames(second, job)).toEqual(drawn);
    expect((await onlineAsks(second)).filter((channel) => WEBSITE_READS.test(channel))).toEqual([]);
    expect(await imageRequests()).toEqual([]);
  }, 600_000);

  it('logged no console errors', () => {
    expect([...first.consoleErrors, ...(second?.consoleErrors ?? [])]).toEqual([]);
  });
});
