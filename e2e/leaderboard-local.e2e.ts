// End-to-end check of "Scores from" on a leaderboard clip, on a synthetic map with three replays
// of it in the library (the one played and two of other players) and the osu! API answered by
// made-up data (see fake-online.ts): the Data section's Local and Both list the other replays in
// the Rows list and in the playback, the website is asked for nothing for Local, the replay being
// played is left out, the choice belongs to the clip it was made on, and the export job keeps the
// replays' values and draws a frame with them.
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
import { answerImportDialog, launchApp, until } from './launch.ts';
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
  await until(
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
  await until(
    () => optionsOf(first),
    (options) => (options.scoresFrom ?? 'website') === from,
  );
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
    await until(listedNames, (names) => names.length === WEBSITE.length);
    expect(await listedNames()).toEqual(WEBSITE);
    expect(await page.textContent(`${INSPECTOR} [data-studio="leaderboard-requests"] b`)).toBe(
      '1 request',
    );
  });

  it('lists the other replays of the difficulty when it is Local: none of the website, no request', async () => {
    const before = await websiteRequests();
    await chooseScoresFrom('local');
    await until(listedNames, (names) => names.length === LOCAL.length);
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
    await until(playbackNames, (names) => names.length === LOCAL.length);
    expect([...(await playbackNames())].sort()).toEqual([...LOCAL].sort());
  });

  it('lists both beside each other when it is Both', async () => {
    await chooseScoresFrom('both');
    await until(listedNames, (names) => names.length === WEBSITE.length + LOCAL.length);
    expect([...(await listedNames())].sort()).toEqual([...WEBSITE, ...LOCAL].sort());
    await until(playbackNames, (names) => names.length === WEBSITE.length + LOCAL.length);
    expect(await page.textContent(`${INSPECTOR} [data-studio="leaderboard-requests"] b`)).toBe(
      '1 request',
    );
  });

  it('applies the rows’ edits to a replay: a tick leaves it off, a typed name replaces its own', async () => {
    const row = `${LISTED}[data-row^="r:"]`;
    const id = (await page.locator(row).first().getAttribute('data-row'))!;
    await page.click(`${row}[data-row="${id}"] input`);
    await until(
      async () => (await savedElementClips(page)).find((clip) => clip.id === first)!.rows,
      (rows) => rows?.edits?.[id]?.shown === false,
    );
    // The row stays in the list, off.
    expect(await page.getAttribute(`${LISTED}[data-row="${id}"]`, 'class')).toContain('is-off');
    expect(await listedNames()).toHaveLength(WEBSITE.length + LOCAL.length);
    await page.click(`${row}[data-row="${id}"] input`);
    await until(
      async () => (await savedElementClips(page)).find((clip) => clip.id === first)!.rows,
      (rows) => rows === undefined,
    );
    // A typed name stands in place of the replay's own, and the replay's has a reset.
    await page.click(`${LISTED}[data-row="${id}"] .studio-rows__name`);
    await page.waitForSelector(`${INSPECTOR} [data-field="row-name"]`);
    const field = `${INSPECTOR} [data-prop="rows:name"] [data-field="row-name"]`;
    await page.fill(field, 'Typed Local');
    await page.locator(field).blur();
    await until(listedNames, (names) => names.includes('Typed Local'));
    expect((await listedNames()).length).toBe(WEBSITE.length + LOCAL.length);
    await page.click(`${INSPECTOR} [data-studio="rows-reset-row"]`);
    await until(listedNames, (names) => !names.includes('Typed Local'));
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

  it('is the clip’s own choice: another leaderboard keeps the website', async () => {
    const known = new Set((await savedElementClips(page)).map((clip) => clip.id));
    const refused = await page.evaluate(async () => {
      const live = window.__ordTestProject!()!;
      const timeline = (
        live.project as { timeline: { video: { clips: { kind: string; start: number }[] }[] } }
      ).timeline;
      const play = timeline.video
        .flatMap((track) => track.clips)
        .find((c) => c.kind === 'playfield')!;
      return window.__ordTestEdit!({ op: 'addElement', type: 'leaderboard', at: play.start });
    });
    expect(refused).toBeNull();
    const second = (
      await until(
        async () => (await savedElementClips(page)).filter((clip) => !known.has(clip.id)),
        (clips) => clips.length > 0,
        { timeoutMs: 30_000 },
      )
    )[0]!.id;
    expect((await optionsOf(second)).scoresFrom ?? 'website').toBe('website');
    expect((await optionsOf(first)).scoresFrom).toBe('both');
  });
});
