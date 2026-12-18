// End-to-end check of "Scores from" on a leaderboard clip, of what only the running application
// shows: on a synthetic map with three replays of it in the library (the one played and two of
// other players) and the osu! API answered by made-up data (see fake-online.ts), the Data
// section's Local and Both list the other replays (read from the library through its IPC) in the
// Rows list and in the playback, the website is asked for nothing for Local, and the export job
// keeps the replays' values and draws a frame with them. What a board lists, ranks and edits is
// proved by the unit tests of the board pool and the widgets.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { elementClipsOf } from '@ord/core/edit';
import type { ExportJob } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { drawnFrameHashes, exportFramesDir, extractFrame, runExport } from './export-run.ts';
import { fakeOnlineAnswers, onlineAsks } from './fake-online.ts';
import { waitForInspector } from './inspector.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { savedElementClips, playerJob, quickJob, selectClip } from './studio-elements.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { autoReplayFile, syntheticReplayFile } from './synthetic-replay.ts';

let launched: LaunchedApp;
let page: Page;
let first: string;

const OSU_TEXT = syntheticOsuFile('click.wav');
const INSPECTOR = '[data-studio="inspector"]';
const LIST = `${INSPECTOR} [data-studio="rows-list"]`;
const LISTED = `${LIST} [data-row]:not([data-row="live"])`;
/** The players of the website's board (fictional). */
const WEBSITE = ['Fake Rival A', 'Fake Rival B', 'Fake Rival C', 'Fake Rival D', 'Fake Rival E'];
/** The other replays of the difficulty in the library (fictional players). */
const LOCAL = ['Local Ana', 'Local Bo'];

/** Imports the synthetic set with its three replays, plays the one of the Synthetic Player and pauses it. */
async function importAndPlay(): Promise<void> {
  const picked = path.join(launched.tempDir, 'picked');
  await mkdir(picked, { recursive: true });
  const set = path.join(picked, 'Synthetic Artist - Synthetic Song.osz');
  await writeFile(
    set,
    makeZip([
      { name: 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu', data: OSU_TEXT },
      { name: 'click.wav', data: clickTrackWav(8000), deflate: true },
    ]),
  );
  const replays = [
    ['Synthetic Player', syntheticReplayFile(OSU_TEXT)],
    [
      LOCAL[0]!,
      autoReplayFile(OSU_TEXT, {
        playerName: LOCAL[0]!,
        objects: 3,
        maxCombo: 5,
        timestamp: 1_700_000_001_000,
      }),
    ],
    [
      LOCAL[1]!,
      autoReplayFile(OSU_TEXT, {
        playerName: LOCAL[1]!,
        objects: 2,
        maxCombo: 4,
        timestamp: 1_700_000_002_000,
      }),
    ],
  ] as const;
  const files = [set];
  for (const [name, bytes] of replays) {
    const file = path.join(picked, `${name} - Synthetic Song.osr`);
    await writeFile(file, bytes);
    files.push(file);
  }
  await answerImportDialog(launched.app, files);
  await page.waitForSelector('#beatmap-sets[data-state="ready"]');
  await page.click('#import-button');
  await page.click('[data-item="import-files"]');
  await page.waitForSelector('#beatmap-sets[data-count="1"]');
  await page.waitForSelector('#detail [data-replay]');
  await untilValue(
    () => page.locator('#detail [data-replay]').count(),
    (count) => count === 3,
    { timeoutMs: 30_000 },
  );
  await page
    .locator('#detail [data-replay]', { hasText: 'Synthetic Player' })
    .locator('[data-action="play-replay"]')
    .click();
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(page, (now) => now.playing);
  await waitForPlayback(page, (now) => (now.widgets?.pp.current ?? 0) >= 30);
  await page.keyboard.press('Space');
  await waitForPlayback(page, (now) => !now.playing);
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.playback[data-studio]');
}

/** The options the saved project has for the clip `id`. */
async function optionsOf(id: string): Promise<Record<string, unknown>> {
  return (await savedElementClips(page)).find((clip) => clip.id === id)!.options;
}

/** The names the Rows list shows, top to bottom. */
function listedNames(): Promise<string[]> {
  return page.$$eval(`${LISTED} .studio-rows__name`, (nodes) =>
    nodes.map((node) => (node.firstChild?.textContent ?? '').trim()),
  );
}

/** The usernames the playback's leaderboard lists, without the replay's own row. */
async function playbackNames(): Promise<string[]> {
  const now = await waitForPlayback(page, (state) => state.widgets?.leaderboard != null);
  return now.widgets!.leaderboard!.rows.filter((row) => !row.live).map((row) => row.username);
}

/** Chooses `from` in the Scores from row of the selected clip and waits for it to be saved. */
async function chooseScoresFrom(from: 'website' | 'local' | 'both'): Promise<void> {
  await page.click(
    `${INSPECTOR} [data-segmented="leaderboard-scores-from"] [data-value="${from}"]`,
  );
  await untilValue(
    () => optionsOf(first),
    (options) => (options.scoresFrom ?? 'website') === from,
  );
}

/** The picture of the studio's preview once it is the video's own frame (drawn in full). */
async function previewHash(): Promise<string> {
  await page.waitForFunction(() => window.__ordTestPreview?.snapshot().exact === true, undefined, {
    timeout: 30_000,
  });
  return (await page.evaluate(() => window.__ordTestPreview!.snapshot().hash))!;
}

/** Waits for the preview to be exactly at frame `index`. */
function previewAtFrame(index: number): Promise<unknown> {
  return page.waitForFunction(
    (wanted) => {
      const status = window.__ordTestPreview?.status();
      return status?.frame === wanted && status.exact;
    },
    index,
    { timeout: 30_000 },
  );
}

/** The picture of the frame on show, drawn again from the project: the playhead goes away and back. */
async function drawnAgain(): Promise<string> {
  const frame = await page.evaluate(() => window.__ordTestPreview!.status().frame);
  await page.evaluate((index) => window.__ordTestPreview!.seekFrame(index + 12), frame);
  await previewAtFrame(frame + 12);
  await page.evaluate((index) => window.__ordTestPreview!.seekFrame(index), frame);
  await previewAtFrame(frame);
  return previewHash();
}

/** The requests for a leaderboard of the website made so far (the cache's and the website's). */
async function websiteRequests(): Promise<number> {
  return (await onlineAsks(launched)).filter((channel) => channel.endsWith('eaderboard')).length;
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  await fakeOnlineAnswers(launched, { players: WEBSITE.map((name, at) => [name, 400 - at * 50]) });
  await importAndPlay();
  first = (await savedElementClips(page)).find((clip) => clip.type === 'leaderboard')!.id;
  await selectClip(page, first);
  await waitForInspector(page, [first]);
  await page.waitForSelector(LIST);
}, 240_000);

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('where a leaderboard clip takes its scores from', () => {
  it('starts with the website, as every leaderboard of a project saved before did', async () => {
    expect((await optionsOf(first)).scoresFrom ?? 'website').toBe('website');
    const checked = await page.getAttribute(
      `${INSPECTOR} [data-segmented="leaderboard-scores-from"] [aria-checked="true"]`,
      'data-value',
    );
    expect(checked).toBe('website');
    await untilValue(listedNames, (names) => names.length === WEBSITE.length);
    expect(await listedNames()).toEqual(WEBSITE);
    expect(await page.textContent(`${INSPECTOR} [data-studio="leaderboard-requests"] b`)).toBe(
      '1 request',
    );
  });

  it('draws the replays’ rows at once when it is switched to Local while paused, with no play or seek', async () => {
    const website = await previewHash();
    await chooseScoresFrom('local');
    await untilValue(listedNames, (names) => names.length === LOCAL.length);
    await untilValue(playbackNames, (names) => names.length === LOCAL.length);
    expect(await page.evaluate(() => window.__ordTestPreview!.status().playing)).toBe(false);
    // What the preview shows is what drawing the frame again from the same boards gives: the
    // picture was not left as it was before the replays were read. (A replay has no picture to
    // wait for, which is what made the paused frame stand still before.)
    const shown = await previewHash();
    expect(await drawnAgain()).toBe(shown);
    // And it is not the website's picture: the rows changed.
    expect(shown).not.toBe(website);
  });

  it('lists the other replays of the difficulty when it is Local: none of the website, no request', async () => {
    const before = await websiteRequests();
    await chooseScoresFrom('local');
    await untilValue(listedNames, (names) => names.length === LOCAL.length);
    // The replay being played is not among them: it is the replay's own row.
    expect([...(await listedNames())].sort()).toEqual([...LOCAL].sort());
    expect(await page.textContent(`${INSPECTOR} [data-studio="leaderboard-requests"] b`)).toBe(
      '0 requests',
    );
    expect(await websiteRequests()).toBe(before);
    // Each row says where the replay comes from.
    expect(await page.locator(`${LISTED} .studio-rows__origin`).first().textContent()).toBe(
      'imported',
    );
    // The playback lists the same replays.
    await untilValue(playbackNames, (names) => names.length === LOCAL.length);
    expect([...(await playbackNames())].sort()).toEqual([...LOCAL].sort());
  });

  it('lists both beside each other when it is Both', async () => {
    await chooseScoresFrom('both');
    await untilValue(listedNames, (names) => names.length === WEBSITE.length + LOCAL.length);
    expect([...(await listedNames())].sort()).toEqual([...WEBSITE, ...LOCAL].sort());
    await untilValue(playbackNames, (names) => names.length === WEBSITE.length + LOCAL.length);
    expect(await page.textContent(`${INSPECTOR} [data-studio="leaderboard-requests"] b`)).toBe(
      '1 request',
    );
  });

  it('is kept by the export job as the replays’ values, and its frame lists them', async () => {
    const job = await playerJob(page);
    const clip = elementClipsOf(job.timeline).find((entry) => entry.id === first)!;
    expect(clip.options.scoresFrom).toBe('both');
    expect(job.local?.rows.map((row) => row.name).sort()).toEqual([...LOCAL].sort());
    // The values of the replays' files, not the files.
    expect(job.local?.rows[0]).toMatchObject({ source: 'imported', client: 'stable' });
    expect(job.local?.rows.every((row) => /^r:[0-9a-f]{32}$/.test(row.id))).toBe(true);
    // Frames with the replays alone and with the website alone (the replays of Both rank below
    // the website's scores, where the default leaderboard shows no row).
    const from = clip.start + 4000;
    const range = { start: from, end: from + 1500 };
    const out = path.join(launched.tempDir, 'out');
    const only = structuredClone(job) as ExportJob;
    const optionsIn = (copy: ExportJob): Record<string, unknown> =>
      elementClipsOf(copy.timeline).find((entry) => entry.id === first)!.options as Record<
        string,
        unknown
      >;
    optionsIn(only).scoresFrom = 'local';
    const withLocal = await runExport(page, quickJob(only, out, 'local', range));
    expect(withLocal.error).toBeNull();
    const plain = structuredClone(job) as ExportJob;
    optionsIn(plain).scoresFrom = 'website';
    delete plain.local;
    const website = await runExport(page, quickJob(plain, out, 'website', range));
    expect(website.error).toBeNull();
    const hashes = {
      local: await drawnFrameHashes(page, withLocal),
      website: await drawnFrameHashes(page, website),
    };
    expect(hashes.local.length).toBeGreaterThan(0);
    expect(hashes.local.length).toBe(hashes.website.length);
    // The replays' rows change the pictures from the first frames on.
    expect(hashes.local.filter((hash, at) => hash !== hashes.website[at]).length).toBeGreaterThan(
      hashes.local.length / 2,
    );
    await mkdir(exportFramesDir('leaderboard-local'), { recursive: true });
    for (const [name, item] of [
      ['local', withLocal],
      ['website', website],
    ] as const) {
      extractFrame(
        path.join(out, item.fileName ?? name),
        1.3,
        path.join(exportFramesDir('leaderboard-local'), `${name}.png`),
      );
    }
    expect(launched.consoleErrors).toEqual([]);
  });
});
