// End-to-end check of the Rows section of a leaderboard clip, on a synthetic map and its replay
// with the osu! API answered by made-up data (see fake-online.ts): a score is ticked off and on,
// its values are typed and reset, a row of the clip's own is added with a picture, "Select the
// rows with the same name" selects two scores of one name, and the heading's reset gives the
// website's scores back. Every change belongs to the clip it was made on: a second leaderboard
// keeps the website's rows. One export writes the frames of the video with and without the rows:
// they differ, and the picture of the added row is drawn.
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ExportJob, RowEdit } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { ElementClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { FFMPEG, describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { solidPng } from '../test-support/images.ts';
import {
  drawnFrameHashes,
  hashDrawnFrames,
  exportFramesDir,
  extractFrame,
  runExport,
} from './export-run.ts';
import { fakeOnlineAnswers } from './fake-online.ts';
import { waitForInspector } from './inspector.ts';
import { answerImportDialog, launchApp } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import {
  playerJob,
  quickJob,
  openSyntheticReplayStudio,
  savedElementClips,
  selectClip,
  selectClipOnMonitor,
} from './studio-elements.ts';

let launched: LaunchedApp;
let page: Page;
let picture: string;
let first: string;
let second: string;

/** The players of the website's board (fictional), best first: two scores of one name. */
const PLAYERS: readonly (readonly [string, number])[] = [
  ['Fake Rival A', 420],
  ['Fake Twin', 310],
  ['Fake Twin', 200],
  ['Fake Rival D', 95],
  ['Fake Rival E', 41],
  ['Fake Rival F', 12],
];
const INSPECTOR = '[data-studio="inspector"]';
const LIST = `${INSPECTOR} [data-studio="rows-list"]`;
/** The rows of the scores (the replay's own row is listed apart, first). */
const LISTED = `${LIST} [data-row]:not([data-row="live"])`;

/** Adds a leaderboard element at the start of the play; resolves to its id. */
async function addLeaderboard(): Promise<string> {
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
  if (refused !== null) throw new Error(`addElement was refused: ${refused}`);
  const found = await untilValue(
    async () => (await savedElementClips(page)).filter((clip) => !known.has(clip.id)),
    (clips) => clips.length > 0,
    { timeoutMs: 30_000 },
  );
  return found[0]!.id;
}

/** The rows the saved project has for the clip `id`. */
async function rowsOf(id: string): Promise<ElementClip['rows']> {
  return (await savedElementClips(page)).find((clip) => clip.id === id)?.rows;
}

/** The names the list shows, top to bottom. */
function listedNames(): Promise<string[]> {
  return page.$$eval(`${LISTED} .studio-rows__name`, (nodes) =>
    nodes.map((node) => (node.firstChild?.textContent ?? '').trim()),
  );
}

/** The ids of the rows selected in the list. */
function selectedRows(): Promise<string[]> {
  return page.$$eval(`${LISTED}.is-selected`, (rows) =>
    rows.map((row) => row.getAttribute('data-row')!),
  );
}

/**
 * Clicks the monitor's picture of the selected leaderboard from `from` (a fraction of its box's
 * height) downwards, in steps, until the rows selected are other than `before`; resolves to the
 * rows then. Where the rows are is up to the style: the click finds one.
 */
async function clickBoardRow(
  from: number,
  before: readonly string[],
  key?: 'Shift' | 'Control',
): Promise<string[]> {
  const box = (await page.locator('[data-studio="selection"]:not([hidden])').boundingBox())!;
  for (let at = from; at < 0.98; at += 0.02) {
    if (key !== undefined) await page.keyboard.down(key);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height * at);
    if (key !== undefined) await page.keyboard.up(key);
    // A click on nothing of the clip deselects it: it is selected again and the search goes on.
    if ((await page.locator(LIST).count()) === 0) {
      await selectClipOnMonitor(page, first);
      await waitForInspector(page, [first]);
      continue;
    }
    const now = await selectedRows();
    if (now.join() !== before.join()) return now;
  }
  throw new Error('No click on the leaderboard selected a row');
}

/** Selects the clip `id` and has its inspector drawn. */
async function select(id: string): Promise<void> {
  await selectClip(page, id);
  await waitForInspector(page, [id]);
  await page.waitForSelector(`${INSPECTOR} [data-studio="rows-list"]`);
}

/** Types `text` into the field `name` of the selected rows and commits it. */
async function type(name: string, text: string): Promise<void> {
  const field = `${INSPECTOR} [data-prop="rows:${name}"] [data-field="row-${name}"]`;
  await page.fill(field, text);
  await page.locator(field).blur();
}

/** The frame at `seconds` of `file` as RGB bytes. */
function rgbFrame(file: string, seconds: number): Buffer {
  const result = spawnSync(
    FFMPEG,
    ['-v', 'error', '-ss', String(seconds), '-i', file, '-frames:v', '1', '-f', 'rawvideo'].concat([
      '-pix_fmt',
      'rgb24',
      '-',
    ]),
    { maxBuffer: 64 * 1024 * 1024, windowsHide: true },
  );
  if (result.status !== 0) throw new Error(`ffmpeg failed: ${result.stderr.toString()}`);
  return result.stdout;
}

/**
 * How many pixels of `frame` are the picture's magenta as Arc draws a row's picture (dimmed to
 * about half its brightness) within what the encoding changes: nothing else in the video is
 * red and blue with no green.
 */
function magentaPixels(frame: Buffer): number {
  let count = 0;
  for (let at = 0; at + 2 < frame.length; at += 3) {
    const [r, g, b] = [frame[at]!, frame[at + 1]!, frame[at + 2]!];
    if (r > 90 && b > 90 && g < 50 && Math.abs(r - b) < 40) count++;
  }
  return count;
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await hashDrawnFrames(page);
  await page.setViewportSize({ width: 1600, height: 900 });
  const folder = path.join(launched.tempDir, 'pictures');
  await mkdir(folder, { recursive: true });
  picture = path.join(folder, 'Row.png');
  await writeFile(picture, solidPng(96, 96, [255, 0, 255, 255]));
  await fakeOnlineAnswers(launched, { players: PLAYERS });
  await openSyntheticReplayStudio(launched);
  first = (await savedElementClips(page)).find((clip) => clip.type === 'leaderboard')!.id;
  second = await addLeaderboard();
  // Arc draws the pictures of the rows. The second leaderboard is put beside the first, not over it.
  for (const edit of [
    { op: 'setLook', clips: [first], styleId: 'builtin:leaderboard.arc' },
    { op: 'setProperty', clip: second, property: 'position', at: null, value: [900, 0] },
  ]) {
    const refused = await page.evaluate((one) => window.__ordTestEdit!(one as never), edit);
    if (refused !== null) throw new Error(`The edit was refused: ${refused}`);
  }
}, 240_000);

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('the rows of a leaderboard clip', () => {
  it('lists the scores of the website, each ticked', async () => {
    await select(first);
    await untilValue(listedNames, (names) => names.length === PLAYERS.length);
    expect(await listedNames()).toEqual(PLAYERS.map(([name]) => name));
    expect(await page.$$eval(`${LISTED} input:checked`, (boxes) => boxes.length)).toBe(
      PLAYERS.length,
    );
    expect(await rowsOf(first)).toBeUndefined();
    // The replay's own row is always listed, with its tick disabled, and cannot be selected: it
    // stands among the scores by its value, in the place the playback ranks it at.
    const live = `${LIST} [data-row="live"]`;
    expect(await page.isDisabled(`${live} input`)).toBe(true);
    expect(await page.isChecked(`${live} input`)).toBe(true);
    const lines = await page.$$eval(`${LIST} [data-row]`, (rows) =>
      rows.map((row) => row.getAttribute('data-row')),
    );
    const place = Number(await page.textContent(`${live} .studio-rows__place`));
    expect(lines.indexOf('live')).toBe(place - 1);
    expect(place).toBeGreaterThan(1);
    const drawn = await waitForPlayback(page, (now) => now.widgets?.leaderboard != null);
    expect(place).toBe(drawn.widgets!.leaderboard!.liveRank);
    expect(await page.textContent(`${live} .studio-rows__value`)).toMatch(/^\d+\.\d$/);
    // The scores below it have the places after it.
    expect(await page.textContent(`${LISTED}:last-child .studio-rows__place`)).toBe(
      String(PLAYERS.length + 1),
    );
    await page.click(`${live} .studio-rows__name`);
    expect(await selectedRows()).toEqual([]);
  });

  it('leaves a score off with its tick, writing it only on that clip, and lists it again', async () => {
    await page.click(`${LISTED}[data-row="s:2"] input`);
    await untilValue(
      () => rowsOf(first),
      (rows) => rows?.edits?.['s:2']?.shown === false,
    );
    expect(await page.getAttribute(`${LISTED}[data-row="s:2"]`, 'class')).toContain('is-off');
    // The second leaderboard keeps every score.
    expect(await rowsOf(second)).toBeUndefined();
    await page.click(`${LISTED}[data-row="s:2"] input`);
    await untilValue(
      () => rowsOf(first),
      (rows) => rows === undefined,
    );
  });

  it('types a name and a pp, which move the row, and gives the score’s own back', async () => {
    await page.click(`${LISTED}[data-row="s:5"] .studio-rows__name`);
    await page.waitForSelector(`${INSPECTOR} [data-field="row-name"]`);
    await type('name', 'Typed Rival');
    await type('pp', '500');
    await untilValue(
      () => rowsOf(first),
      (rows) => rows?.edits?.['s:5']?.name === 'Typed Rival' && rows.edits['s:5'].pp === 500,
    );
    // Ranked by the value shown: 500 pp is above the 420 of the first.
    expect((await listedNames())[0]).toBe('Typed Rival');
    expect(await rowsOf(second)).toBeUndefined();
    await page.click(`${INSPECTOR} [data-studio="rows-reset-pp"]`);
    await untilValue(
      () => rowsOf(first),
      (rows) => rows?.edits?.['s:5']?.pp === undefined && rows?.edits?.['s:5']?.name !== undefined,
    );
    expect(await listedNames()).toEqual(
      PLAYERS.map(([name], index) => (index === 4 ? 'Typed Rival' : name)),
    );
    await page.click(`${INSPECTOR} [data-studio="rows-reset-row"]`);
    await untilValue(
      () => rowsOf(first),
      (rows) => rows === undefined,
    );
  });

  it('selects the scores with the same name', async () => {
    await page.click(`${LISTED}[data-row="s:2"] .studio-rows__name`);
    await page.click(`${INSPECTOR} [data-studio="rows-same-name"]`);
    await untilValue(
      () =>
        page.$$eval(`${LISTED}.is-selected`, (rows) => rows.map((r) => r.getAttribute('data-row'))),
      (ids) => ids.length === 2 && ids.includes('s:2') && ids.includes('s:3'),
    );
    // A typed value reaches both selected rows.
    await type('combo', '777');
    await untilValue(
      () => rowsOf(first),
      (rows) => rows?.edits?.['s:2']?.combo === 777 && rows.edits['s:3']?.combo === 777,
    );
    await page.click(`${INSPECTOR} [data-studio="rows-reset-row"]`);
    await untilValue(
      () => rowsOf(first),
      (rows) => rows === undefined,
    );
  });

  it('selects rows by keyboard: Tab into the list, the arrows, Space and Enter', async () => {
    const focused = (): Promise<string | null> =>
      page.evaluate(() => document.activeElement?.getAttribute('data-row') ?? null);
    // A click on a row leaves the focus where the keys are the timeline's.
    await page.click(`${LISTED}[data-row="s:1"] .studio-rows__name`);
    await expect.poll(selectedRows).toEqual(['s:1']);
    expect(await focused()).toBeNull();
    await page.focus(`${INSPECTOR} [data-studio="rows-add"]`);
    // The reset button is on the way when something was changed.
    for (let at = 0; at < 2 && (await focused()) === null; at++) await page.keyboard.press('Tab');
    expect(await focused()).toBe('s:1');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    expect(await focused()).toBe('s:3');
    expect(await selectedRows()).toEqual(['s:1']);
    await page.keyboard.press('Space');
    await expect.poll(selectedRows).toEqual(['s:3']);
    // The list was drawn again: the focus is on the same row of it.
    expect(await focused()).toBe('s:3');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Shift+Enter');
    await expect.poll(selectedRows).toEqual(['s:2', 's:3']);
    // Tab goes on to the tick of the row, then out of the list.
    await page.keyboard.press('Tab');
    expect(
      await page.evaluate(() => document.activeElement?.getAttribute('data-field') ?? null),
    ).toBe('row-shown-s:2');
    await page.keyboard.press('Tab');
    expect(await page.evaluate((list) => document.activeElement?.closest(list) ?? null, LIST)).toBe(
      null,
    );
  });

  it('keeps the row that has the focus in view when the keys add it to the selection', async () => {
    // Too low for all the rows.
    await page.evaluate(() => {
      const sheet = document.styleSheets[0]!;
      sheet.insertRule('.studio-rows { max-height: 50px !important; }', sheet.cssRules.length);
    });
    await page.click(`${LISTED}[data-row="s:1"] .studio-rows__name`);
    await expect.poll(selectedRows).toEqual(['s:1']);
    await page.focus(`${LISTED}[data-row="s:5"]`);
    await page.keyboard.press('Control+Space');
    await expect.poll(selectedRows).toEqual(['s:1', 's:5']);
    const inView = await page.evaluate(() => {
      const row = document.activeElement!;
      const list = row.closest('.studio-rows')!.getBoundingClientRect();
      const { top, bottom } = row.getBoundingClientRect();
      return { row: row.getAttribute('data-row'), whole: top >= list.top && bottom <= list.bottom };
    });
    expect(inView).toEqual({ row: 's:5', whole: true });
    await page.evaluate(() => {
      const sheet = document.styleSheets[0]!;
      sheet.deleteRule(sheet.cssRules.length - 1);
    });
  });

  it('selects a row by a click on it on the monitor, and more rows with Shift, as the list does', async () => {
    await selectClipOnMonitor(page, first);
    await waitForInspector(page, [first]);
    // The top row of the board is the first score: the click selects it in the list.
    expect(await clickBoardRow(0.02, await selectedRows())).toEqual(['s:1']);
    await page.waitForSelector(`${INSPECTOR} [data-field="row-name"]`);
    expect(await page.getAttribute(`${INSPECTOR} [data-field="row-name"]`, 'placeholder')).toBe(
      PLAYERS[0]![0],
    );
    // Shift reaches down from it: the rows between are selected too, and the clip stays selected.
    const range = await clickBoardRow(0.3, ['s:1'], 'Shift');
    expect(range[0]).toBe('s:1');
    expect(range.length).toBeGreaterThan(1);
    expect(await rowsOf(first)).toBeUndefined();
    expect(await page.$$eval('.tl-clip[aria-selected="true"]', (clips) => clips.length)).toBe(1);
  });

  it('adds a row of its own with a picture, and puts everything back with the heading’s reset', async () => {
    await page.click(`${INSPECTOR} [data-studio="rows-add"]`);
    await page.waitForSelector(`${INSPECTOR} [data-field="row-name"]`);
    await type('name', 'Added Rival');
    await type('pp', '5000');
    // What is typed for the added row is kept with the typed values of the other rows.
    const typedForAdded = (rows: ElementClip['rows']): RowEdit | undefined =>
      rows?.added[0] === undefined ? undefined : rows.edits[`a:${rows.added[0].id}`];
    await untilValue(
      () => rowsOf(first),
      (rows) => typedForAdded(rows)?.name === 'Added Rival' && typedForAdded(rows)?.pp === 5000,
    );
    expect((await listedNames())[0]).toBe('Added Rival');
    expect(await page.locator(LISTED).first().locator('.studio-rows__origin').textContent()).toBe(
      'added',
    );
    await answerImportDialog(launched.app, [picture]);
    await page.click(`${INSPECTOR} [data-prop="rows:avatar"] [data-asset-pick="avatar"]`);
    await untilValue(
      () => rowsOf(first),
      (rows) => typedForAdded(rows)?.avatar?.asset?.name === 'Row.png',
      { timeoutMs: 30_000 },
    );
    expect(await rowsOf(second)).toBeUndefined();
    expect((await savedElementClips(page)).find((c) => c.id === second)?.rows).toBeUndefined();
  });

  it('reach the frames an export writes: the row and its picture', async () => {
    const job = await playerJob(page);
    const clip = elementClipsOf(job.timeline).find((entry) => entry.id === first)!;
    expect(job.look.assets.map((asset) => asset.name)).toContain('Row.png');
    const from = clip.start + 4000;
    const range = { start: from, end: from + 1500 };
    const out = path.join(launched.tempDir, 'out');
    const withRows = await runExport(page, quickJob(job, out, 'with', range));
    expect(withRows.error).toBeNull();
    const plain = structuredClone(job) as ExportJob;
    delete (
      elementClipsOf(plain.timeline).find((entry) => entry.id === first) as { rows?: unknown }
    ).rows;
    plain.look.assets = [];
    const without = await runExport(page, quickJob(plain, out, 'without', range));
    expect(without.error).toBeNull();
    const hashes = {
      with: await drawnFrameHashes(page, withRows),
      without: await drawnFrameHashes(page, without),
    };
    expect(hashes.with.length).toBeGreaterThan(10);
    expect(hashes.with.filter((hash, at) => hash !== hashes.without[at]).length).toBeGreaterThan(
      hashes.with.length / 2,
    );
    const middle = (withRows.progress?.frames ?? 0) / 30 / 2;
    await mkdir(exportFramesDir('board-rows'), { recursive: true });
    for (const [name, item] of [
      ['with', withRows],
      ['without', without],
    ] as const) {
      extractFrame(
        path.join(out, item.fileName ?? name),
        middle,
        path.join(exportFramesDir('board-rows'), `${name}.png`),
      );
    }
    expect(magentaPixels(rgbFrame(path.join(out, withRows.fileName!), middle))).toBeGreaterThan(50);
    expect(magentaPixels(rgbFrame(path.join(out, without.fileName!), middle))).toBe(0);
  });

  it('gives the website’s scores back with the heading’s reset', async () => {
    await select(first);
    await page.click(`${INSPECTOR} [data-studio="rows-reset"]`);
    await untilValue(
      () => rowsOf(first),
      (rows) => rows === undefined,
    );
    expect(await listedNames()).toEqual(PLAYERS.map(([name]) => name));
    expect(await page.isDisabled(`${INSPECTOR} [data-studio="rows-reset"]`)).toBe(true);
    expect(launched.consoleErrors).toEqual([]);
  });
});
