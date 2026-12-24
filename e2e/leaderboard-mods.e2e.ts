// End-to-end check of the leaderboard's mods filter: the inspector's Data section of the
// leaderboard (Order, Mods: Global, Same as replay, Custom; the NM toggle, "Add combination", the
// chosen combinations with their request counts, the variant switches, the number of website
// requests and the limit of 30), and what the playback then draws: a leaderboard of the records of
// the combinations chosen only, asked for as the filter names them (HD variants and NC, never SD,
// PF or CL), with the SD and PF switches applied to what the website answers. The leaderboard
// follows the inspector without reopening the playback, an export made after a change carries the
// board of the layout, and a board with failed requests is told to the user and to the export.
// The website is stood in for by made-up answers in the main process (`fakeOnlineAnswers`), which
// ignore CL, SD and PF in a request as the website does; the players are fictional.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { elementClipsOf } from '@ord/core/edit';
import type { ExportBoard, ExportJob } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { failLeaderboardRequests, fakeOnlineAnswers, leaderboardAsks } from './fake-online.ts';
import type { FakeFilteredBoards } from './fake-online.ts';
import { exportEnd } from './export-run.ts';
import { answerImportDialog, invoke, launchApp } from './launch.ts';
import { untilValue } from './timing.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import type { PlaybackSnapshot } from './player.ts';
import { waitForInspector } from './inspector.ts';
import { savedProjectWhen } from './saved.ts';
import { saveShot } from './shots.ts';
import {
  playerJob,
  quickJob,
  savedElementClips,
  savedClipIdsOfType,
  selectClip,
} from './studio-elements.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { syntheticReplayFile } from './synthetic-replay.ts';
import { settledBox, stillBox } from './layout.ts';
import { clickStyle } from './style-menu.ts';

/**
 * The board of the leaderboard clip in a job: the one with its mods filter. The cards that read the
 * place keep the global board of their own besides it (each clip has its own Data).
 */
function filteredBoard(job: ExportJob): ExportBoard {
  const board = job.online.boards.find(
    (entry) => (JSON.parse(entry.filter) as { mode: string }).mode !== 'global',
  );
  if (board === undefined) throw new Error('the job keeps no board with a mods filter');
  return board;
}

let launched: LaunchedApp;
let page: Page;

const OSU_TEXT = syntheticOsuFile('click.wav');

/** The made-up records by the mods they were set with. */
const BOARDS: FakeFilteredBoards = {
  DT: [
    ['Fake DT A', 300],
    ['Fake DT B', 200],
  ],
  NC: [['Fake NC C', 250]],
  DTHD: [
    ['Fake DT A', 320],
    ['Fake HD D', 100],
  ],
  // The website lists these under a request for DT (it ignores SD, PF and CL).
  DTSD: [['Fake SD E', 400]],
  DTPF: [['Fake PF F', 350]],
  DTCL: [['Fake CL G', 150]],
  // Asked for only by "same as replay": the replay has no mods.
  NM: [['Fake NM E', 150]],
  HD: [['Fake HD F', 90]],
  // Never asked for.
  HR: [['Fake HR G', 500]],
};

/** The requests of a custom filter with `DT` and HD, in the order they are sent. */
const DT_REQUESTS = ['DT', 'DTHD', 'NC', 'NCHD'];

/** The players of a custom filter with `DT`, best first, by what the switches keep. */
const EVERYONE = [
  'Fake SD E',
  'Fake PF F',
  'Fake DT A',
  'Fake NC C',
  'Fake DT B',
  'Fake CL G',
  'Fake HD D',
];
const WITHOUT_SD = EVERYONE.filter((name) => name !== 'Fake SD E');
const WITHOUT_PF = EVERYONE.filter((name) => name !== 'Fake PF F');
const WITHOUT_BOTH = WITHOUT_SD.filter((name) => name !== 'Fake PF F');
const GLOBAL_PLAYERS = [
  'Fake Rival A',
  'Fake Rival B',
  'Fake Rival C',
  'Fake Rival D',
  'Fake Rival E',
  'Fake Rival F',
];

const MODE = '[data-segmented="leaderboard-mods-mode"]';
const ROWS = '[data-studio="inspector"]';
const ADD = '[data-studio="leaderboard-add"]';
const MODS = '[data-studio="leaderboard-mods"]';

/** The mode button of the Mods control. */
const mode = (value: 'global' | 'replay' | 'custom'): string => `${MODE} [data-value="${value}"]`;

/** Selects the leaderboard's clip on the time line (its panel has the data settings). */
async function selectBoard(): Promise<void> {
  await selectClip(page, (await savedClipIdsOfType(page, 'leaderboard'))[0]!);
}

/** Waits until the "Website requests" line says `text` (the panel is drawn on the next frame). */
async function expectRequests(text: string): Promise<void> {
  await page.waitForFunction(
    (expected) =>
      document.querySelector('[data-studio="leaderboard-requests"] b')?.textContent === expected,
    text,
    { timeout: 5000 },
  );
}

/** How many times the inspector's contents were drawn again since this was first called. */
async function inspectorDraws(): Promise<number> {
  return page.evaluate(() => {
    const body = document.querySelector<HTMLElement>('[data-studio="inspector"]')!;
    const seen = body as HTMLElement & { __draws?: number };
    if (seen.__draws === undefined) {
      seen.__draws = 0;
      new MutationObserver((records) => {
        seen.__draws! += records.length;
      }).observe(body, { childList: true });
    }
    return seen.__draws;
  });
}

/**
 * Makes the studio draw the inspector again for something that is not an edit of the clip (the
 * playhead moves a frame, as the preview's views finishing drawing and scores arriving do), and
 * waits until it has.
 */
async function redrawInspector(): Promise<void> {
  const before = await inspectorDraws();
  await page.keyboard.press('ArrowRight');
  await untilValue(inspectorDraws, (draws) => draws > before, {
    timeoutMs: 10_000,
    intervalMs: 50,
  });
}

/** Picks `mods` in the combination builder (a toggle each) and adds the combination. */
async function addCombination(...mods: string[]): Promise<void> {
  for (const mod of mods) await page.click(`${MODS} [data-mod="${mod}"]`);
  await page.click(ADD);
  // The panel is drawn again from the layout: the combination is in the list.
  await page.waitForSelector(`[data-combo="${mods.join('') || 'NM'}"]`);
}

const isPressed = async (selector: string): Promise<boolean> =>
  (await page.getAttribute(selector, 'aria-pressed')) === 'true';

/** The leaderboard the playback draws from now: its players best first, filter text and order. */
async function board() {
  const state = await waitForPlayback(page, (now) => now.leaderboard != null);
  return state.leaderboard!;
}

/** Waits until the leaderboard the playback draws has exactly `players`, best first. */
async function waitForBoard(players: readonly string[]): Promise<void> {
  const wanted = JSON.stringify(players);
  const state = await waitForPlayback(
    page,
    (now) => JSON.stringify(now.leaderboard?.players) === wanted,
    20_000,
  ).catch(async (error: unknown) => {
    throw new Error(`The board is ${JSON.stringify((await board()).players)}, not ${wanted}`, {
      cause: error,
    });
  });
  expect(state.leaderboard!.players).toEqual(players);
}

/** The rows' names but the play's own, in the frame of widget values the playback drew last. */
const drawnRows = (widgets: PlaybackSnapshot['widgets']): string[] | null =>
  widgets?.leaderboard?.rows.filter((row) => !row.live).map((row) => row.username) ?? null;

/**
 * The names of the leaderboard's rows but the play's own, as the playback draws them, once the
 * frame drawn shows `players`. The board the sources hold (`board()`) changes at once, but the
 * frame is drawn in the animation frame after it, which a busy computer makes a while later.
 */
async function drawnPlayers(players: readonly string[]): Promise<string[]> {
  let seen: string[] | null = null;
  await waitForPlayback(
    page,
    (now) => {
      seen = drawnRows(now.widgets);
      return JSON.stringify(seen) === JSON.stringify(players);
    },
    20_000,
  ).catch((error: unknown) => {
    throw new Error(`The frame draws ${JSON.stringify(seen)}, not ${JSON.stringify(players)}`, {
      cause: error,
    });
  });
  return seen!;
}

/** A hash of the studio preview's picture (what the monitor draws of the video). */
const previewHash = (): Promise<string | null> =>
  page.evaluate(() => window.__ordTestPreview?.snapshot().hash ?? null);

/** Waits until the studio preview's picture is not the one with `hash` any more. */
async function previewChangedFrom(hash: string | null): Promise<void> {
  await untilValue(previewHash, (now) => now !== null && now !== hash, {
    timeoutMs: 20_000,
    intervalMs: 200,
  });
}

/** Moves the pointer onto the middle of `selector` (a control that takes no pointer events) and reads its tip. */
async function tipOf(selector: string): Promise<string> {
  const box = await settledBox(page.locator(selector));
  await page.mouse.move(box.x - 40, box.y - 40);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
  const tip = page.locator('.tooltip.is-open');
  await tip.waitFor({ timeout: 5000 });
  return (await tip.textContent()) ?? '';
}

/** Leaves the studio and plays the replay again, so that the leaderboard is loaded as the layout says. */
async function reopenPlayback(): Promise<void> {
  await page.click('[data-tip="Back to the library"]');
  await page.waitForSelector('#detail [data-replay] [data-action="play-replay"]');
  await page.click('#detail [data-replay] [data-action="play-replay"]');
  await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
  await waitForPlayback(page, (now) => now.playing);
  await page.keyboard.press('Space');
  await waitForPlayback(page, (now) => !now.playing);
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await page.setViewportSize({ width: 1600, height: 900 });
  await fakeOnlineAnswers(launched, { boards: BOARDS });
});

afterAll(async () => {
  await launched?.close();
});

describe('the leaderboard mods filter', () => {
  it('opens the studio on the synthetic replay', async () => {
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
    await page.click('#detail [data-replay] [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (now) => now.playing);
    await page.keyboard.press('Space');
    await waitForPlayback(page, (now) => !now.playing);
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
  });

  it('draws the global leaderboard before any filter is chosen', async () => {
    expect(await drawnPlayers(GLOBAL_PLAYERS)).toEqual(GLOBAL_PLAYERS);
    expect((await board()).filter).toBe('');
    // A new leaderboard ranks by pp.
    expect((await board()).order).toBe('pp');
    // The global leaderboard is one request without mods: none of the filtered ones.
    expect(await leaderboardAsks(launched)).toEqual([]);
  });

  it('shows Order (by PP at first) and Mods in a Data section, global first', async () => {
    await selectBoard();
    const inspector = page.locator(ROWS);
    expect(await inspector.locator('.studio-sec', { hasText: /^Data$/ }).count()).toBe(1);
    expect(await page.isVisible('[data-segmented="leaderboard-order"]')).toBe(true);
    expect(
      await page.getAttribute(
        '[data-segmented="leaderboard-order"] [data-value="pp"]',
        'aria-checked',
      ),
    ).toBe('true');
    // The choices stand in the order the guide lists them: PP (the default) first.
    expect(
      await page.$$eval('[data-segmented="leaderboard-order"] [data-value]', (buttons) =>
        buttons.map((button) => button.getAttribute('data-value')),
      ),
    ).toEqual(['pp', 'score']);
    expect(await page.getAttribute(mode('global'), 'aria-checked')).toBe('true');
    await expectRequests('1 request');
    // Global has no combinations and no variants; the generic form no longer draws the filter.
    expect(await page.isVisible(MODS)).toBe(false);
    expect(await page.isVisible('[data-switch="leaderboard-hd"]')).toBe(false);
    expect(await page.isVisible('[data-field="option-modsMode"]')).toBe(false);
    expect(await page.isVisible('[data-field="option-order"]')).toBe(false);
    // Rows stays an option of the style.
    expect(await page.isVisible('[data-field="option-rows"]')).toBe(true);
  });

  it('keeps every row of the section inside the panel', async () => {
    await page.click(mode('custom'));
    await page.waitForSelector(MODS);
    await addCombination('DT');
    const panel = await stillBox(page.locator('[data-studio="inspector"]'));
    const parts = page.locator(
      `${MODS}, .studio-combo, .studio-requests, [data-segmented^="leaderboard"], [data-switch^="leaderboard"], .studio-row`,
    );
    expect(await parts.count()).toBeGreaterThan(6);
    for (const box of await parts.evaluateAll((nodes) =>
      nodes.map((node) => {
        const { left, right } = node.getBoundingClientRect();
        return { left, right };
      }),
    )) {
      expect(box.left).toBeGreaterThanOrEqual(panel.x);
      expect(box.right).toBeLessThanOrEqual(panel.x + panel.width);
    }
    await page.click('[data-combo="DT"] [data-studio="leaderboard-remove"]');
    await page.waitForSelector('[data-combo="DT"]', { state: 'detached' });
    await page.click(mode('global'));
    await page.waitForSelector(MODS, { state: 'detached' });
    await waitForBoard(GLOBAL_PLAYERS);
  });

  it('counts the requests of "same as replay" and shows the three variant switches', async () => {
    await page.click(mode('replay'));
    await page.waitForSelector('[data-switch="leaderboard-hd"]');
    // The replay has no mods: NM, without and with HD. SD and PF are not asked for.
    await expectRequests('2 requests');
    for (const key of ['hd', 'sd', 'pf']) {
      expect(await page.getAttribute(`[data-switch="leaderboard-${key}"]`, 'aria-checked')).toBe(
        'true',
      );
    }
    await page.click('[data-switch="leaderboard-hd"]');
    await expectRequests('1 request');
    await page.click('[data-switch="leaderboard-hd"]');
    await expectRequests('2 requests');
    // The SD and PF switches never change how many requests the website is asked for.
    for (const key of ['sd', 'pf']) {
      await page.click(`[data-switch="leaderboard-${key}"]`);
      await expectRequests('2 requests');
      await page.click(`[data-switch="leaderboard-${key}"]`);
    }
    expect(await page.isVisible(MODS)).toBe(false);
  });

  it('builds combinations: NM first, any other mod ends NM, NM clears the others', async () => {
    await page.click(mode('custom'));
    await page.waitForSelector(MODS);
    const toggles = await page.locator(`${MODS} [data-mod]`).allTextContents();
    expect(toggles).toEqual(['NM', 'EZ', 'DT', 'HT', 'HR', 'FL', 'NF', 'SO']);
    const nm = `${MODS} [data-mod="NM"]`;
    const dt = `${MODS} [data-mod="DT"]`;
    const hr = `${MODS} [data-mod="HR"]`;
    expect(await isPressed(nm)).toBe(true);
    expect(await page.textContent('[data-studio="leaderboard-picked"]')).toBe('NM');
    await page.click(hr);
    await page.click(dt);
    expect(await isPressed(nm)).toBe(false);
    expect(await page.textContent('[data-studio="leaderboard-picked"]')).toBe('DTHR');
    await page.click(nm);
    expect(await isPressed(hr)).toBe(false);
    expect(await isPressed(dt)).toBe(false);
    expect(await page.textContent('[data-studio="leaderboard-picked"]')).toBe('NM');
    expect(await page.textContent('[data-studio="inspector"]')).toContain('No combinations');
    await expectRequests('0 requests');
  });

  it('cannot hold Easy with Hard Rock or Half Time with Double Time', async () => {
    const pick = (mod: string) => page.click(`${MODS} [data-mod="${mod}"]`);
    const picked = () => page.textContent('[data-studio="leaderboard-picked"]');
    await pick('HR');
    await pick('EZ');
    expect(await picked()).toBe('EZ');
    expect(await isPressed(`${MODS} [data-mod="HR"]`)).toBe(false);
    await pick('HR');
    expect(await picked()).toBe('HR');
    await pick('DT');
    await pick('HT');
    expect(await picked()).toBe('HTHR');
    await pick('DT');
    expect(await picked()).toBe('DTHR');
    await page.click(`${MODS} [data-mod="NM"]`);
  });

  it('keeps the mods picked while the panel is drawn again, and drops them with an edit', async () => {
    const picked = () => page.textContent('[data-studio="leaderboard-picked"]');
    const order = (value: 'pp' | 'score') =>
      `[data-segmented="leaderboard-order"] [data-value="${value}"]`;
    await page.click(`${MODS} [data-mod="HR"]`);
    await redrawInspector();
    expect(await picked()).toBe('HR');
    expect(await isPressed(`${MODS} [data-mod="HR"]`)).toBe(true);
    // An edit of the clip starts the next combination from nothing. The picks that follow it at
    // once (as soon as the panel is drawn for the edit) survive the redraws after it.
    await page.click(order('score'));
    await waitForInspector(page);
    expect(await picked()).toBe('NM');
    await page.click(`${MODS} [data-mod="DT"]`);
    await redrawInspector();
    await redrawInspector();
    expect(await picked()).toBe('DT');
    expect(await isPressed(`${MODS} [data-mod="DT"]`)).toBe(true);
    await page.click(order('pp'));
    await waitForInspector(page);
    expect(await picked()).toBe('NM');
    // Picks are not brought back by selecting the same leaderboard again after another clip.
    await page.click(`${MODS} [data-mod="HR"]`);
    await selectClip(page, (await savedClipIdsOfType(page, 'pp'))[0]!);
    await waitForInspector(page);
    await selectBoard();
    await waitForInspector(page);
    expect(await picked()).toBe('NM');
    // Nor by the combinations being left (another mode) and opened again.
    await page.click(`${MODS} [data-mod="HR"]`);
    await page.click(mode('global'));
    await page.waitForSelector(MODS, { state: 'detached' });
    await page.click(mode('custom'));
    await page.waitForSelector(MODS);
    expect(await picked()).toBe('NM');
  });

  it('adds and removes combinations, with the requests each takes', async () => {
    await addCombination();
    await page.waitForSelector('[data-combo="NM"]');
    expect(await page.textContent('[data-combo="NM"] .studio-combo__count')).toBe('2 requests');
    // NM is in the list: it cannot be added twice.
    expect(await page.isDisabled(ADD)).toBe(true);
    expect(await page.getAttribute(ADD, 'data-tip')).toContain('in the list already');
    await addCombination('HR');
    await addCombination('DT');
    await page.waitForSelector('[data-combo="DT"]');
    expect(await page.textContent('[data-combo="DT"] .studio-combo__count')).toBe('4 requests');
    expect(await page.textContent('[data-combo="HR"] .studio-combo__count')).toBe('2 requests');
    await expectRequests('8 requests');
    await page.click('[data-combo="NM"] [data-studio="leaderboard-remove"]');
    await page.waitForSelector('[data-combo="NM"]', { state: 'detached' });
    await expectRequests('6 requests');
    await page.click('[data-combo="HR"] [data-studio="leaderboard-remove"]');
    await page.waitForSelector('[data-combo="HR"]', { state: 'detached' });
    await expectRequests('4 requests');
    await savedProjectWhen(page, (saved) =>
      saved.project.timeline.video.some((track) =>
        track.clips.some(
          (clip) =>
            clip.kind === 'element' &&
            clip.type === 'leaderboard' &&
            clip.options.modsCombos === 'DT',
        ),
      ),
    );
    const saved = (await savedElementClips(page)).find((clip) => clip.type === 'leaderboard')!;
    expect(saved.options).toMatchObject({
      modsMode: 'custom',
      modsCombos: 'DT',
      modsHd: true,
      modsSd: true,
      modsPf: true,
    });
  });

  it('shows the leaderboard of the filter at once, without opening the playback again', async () => {
    // The edits of the combinations loaded it already: DT and NC, each without and with HD, and the
    // records the website lists under them (SD, PF and CL included).
    await waitForBoard(EVERYONE);
    expect((await board()).filter).toBe('DT');
    const asked = await leaderboardAsks(launched);
    for (const request of DT_REQUESTS) expect(asked).toContain(request);
    // SD, PF and CL are never asked for.
    expect(asked.filter((mods) => /SD|PF|CL/.test(mods))).toEqual([]);
  });

  it('applies the SD and PF switches to the records the website answered, asking nothing new', async () => {
    const asks = (await leaderboardAsks(launched)).length;
    const hash = await previewHash();
    await page.click('[data-switch="leaderboard-sd"]');
    await waitForBoard(WITHOUT_SD);
    // The drawn picture follows too: the studio's monitor shows the new board.
    await previewChangedFrom(hash);
    await page.click('[data-switch="leaderboard-pf"]');
    await waitForBoard(WITHOUT_BOTH);
    // CL is never left out.
    expect(WITHOUT_BOTH).toContain('Fake CL G');
    await page.click('[data-switch="leaderboard-sd"]');
    await waitForBoard(WITHOUT_PF);
    await page.click('[data-switch="leaderboard-pf"]');
    await waitForBoard(EVERYONE);
    // Every change came from what the API client kept: the website was not asked again.
    expect((await leaderboardAsks(launched)).length).toBe(asks);
  });

  it('follows the order and the mods in the inspector as they change', async () => {
    await page.click('[data-segmented="leaderboard-order"] [data-value="pp"]');
    await untilValue(board, (now) => now.order === 'pp', { timeoutMs: 20_000, intervalMs: 200 });
    expect((await board()).players).toEqual(EVERYONE);
    await page.click('[data-segmented="leaderboard-order"] [data-value="score"]');
    await untilValue(board, (now) => now.order === 'score', { timeoutMs: 20_000, intervalMs: 200 });
    // Another mode: the global leaderboard again, with no filter text.
    await page.click(mode('global'));
    await waitForBoard(GLOBAL_PLAYERS);
    expect((await board()).filter).toBe('');
    await page.click(mode('custom'));
    await page.waitForSelector(MODS);
    await waitForBoard(EVERYONE);
    expect((await board()).filter).toBe('DT');
  });

  it('keeps the play’s scene data while the answers are the same: another order asks for nothing', async () => {
    const name = (): Promise<number | null> => page.evaluate(() => window.__ordTestPlayScenes!());
    await untilValue(name, (now) => now !== null, { timeoutMs: 30_000, intervalMs: 300 });
    const before = await name();
    // The same board: the same data.
    expect(await name()).toBe(before);
    await page.click('[data-segmented="leaderboard-order"] [data-value="pp"]');
    await untilValue(board, (now) => now.order === 'pp', { timeoutMs: 20_000, intervalMs: 200 });
    // The order only sorts the answers the board already has: no request, no new data (the cards
    // rank the play among boards of their own, which this edit did not touch).
    expect(await name()).toBe(before);
    await page.click('[data-segmented="leaderboard-order"] [data-value="score"]');
    await untilValue(board, (now) => now.order === 'score', { timeoutMs: 20_000, intervalMs: 200 });
  });

  it('makes an export of the layout from the board of the layout, changed a moment ago', async () => {
    await page.click(mode('replay'));
    await page.waitForSelector('[data-switch="leaderboard-hd"]');
    await page.click('[data-switch="leaderboard-sd"]');
    // At once, before the preview has caught up: the job still carries the board of the layout.
    const job = await playerJob(page);
    const names = filteredBoard(job).scores!.map((score) => score.user.username);
    // Same as replay: NM and HD (no record of these has SD).
    expect(names).toEqual(['Fake NM E', 'Fake HD F']);
    expect(filteredBoard(job).incomplete).toBe(false);
    const options = elementClipsOf(job.timeline).find(
      (clip) => clip.type === 'leaderboard',
    )!.options;
    expect(options).toMatchObject({ modsMode: 'replay', modsSd: false });
    await waitForBoard(['Fake NM E', 'Fake HD F']);
    await page.click('[data-switch="leaderboard-sd"]');
    await page.click(mode('custom'));
    await waitForBoard(EVERYONE);
  });

  it('stops at 30 requests: Add and the HD switch that would pass it are off, with the reason', async () => {
    // Seven combinations with DT take 28 requests.
    for (const mods of [
      ['HR', 'DT'],
      ['EZ', 'DT'],
      ['NF', 'DT'],
      ['EZ', 'NF', 'DT'],
      ['HR', 'DT', 'FL'],
      ['DT', 'SO'],
    ]) {
      await addCombination(...mods);
    }
    await expectRequests('28 requests');
    // The count is amber from 13 requests on (8 earlier, 28 now).
    expect(await page.locator('.studio-requests--many').count()).toBe(1);
    // An eighth would take 32.
    await page.click(`${MODS} [data-mod="HR"]`);
    await page.click(`${MODS} [data-mod="DT"]`);
    await page.click(`${MODS} [data-mod="SO"]`);
    expect(await page.isDisabled(ADD)).toBe(true);
    expect(await page.getAttribute(ADD, 'data-tip')).toContain('more than 30');
    // The reason shows when the pointer rests on the disabled button.
    expect(await tipOf(ADD)).toContain('more than 30');
    // SD and PF never come near it. With HD off the combinations take half the requests: the
    // eighth can be added, and HD cannot be turned on again.
    await page.click('[data-switch="leaderboard-hd"]');
    await expectRequests('14 requests');
    await addCombination('HR', 'DT', 'SO');
    await expectRequests('16 requests');
    expect(await page.isDisabled('[data-switch="leaderboard-hd"]')).toBe(true);
    expect(await page.getAttribute('[data-switch="leaderboard-hd"]', 'aria-checked')).toBe('false');
    expect(await page.isDisabled('[data-switch="leaderboard-sd"]')).toBe(false);
    expect(await page.isDisabled('[data-switch="leaderboard-pf"]')).toBe(false);
    // The disabled switch says why too.
    expect(await tipOf('[data-switch="leaderboard-hd"]')).toContain('more than 30');
    // Leaving the list at DT alone.
    for (const combination of ['HRDT', 'EZDT', 'NFDT', 'EZNFDT', 'HRDTFL', 'DTSO', 'HRDTSO']) {
      await page.click(`[data-combo="${combination}"] [data-studio="leaderboard-remove"]`);
      await page.waitForSelector(`[data-combo="${combination}"]`, { state: 'detached' });
    }
    await page.click('[data-switch="leaderboard-hd"]');
    await expectRequests('4 requests');
    expect(await page.locator('.studio-requests--many').count()).toBe(0);
    await waitForBoard(EVERYONE);
  });

  it('keeps the filter when the leaderboard is drawn in another style', async () => {
    await saveShot(page.locator('.studio-insp'), 'leaderboard-mods-inspector');
    await clickStyle(page, 'builtin:leaderboard.compact');
    await page.waitForSelector('[data-style="builtin:leaderboard.compact"][aria-pressed="true"]');
    expect(await page.getAttribute(mode('custom'), 'aria-checked')).toBe('true');
    await expectRequests('4 requests');
    await clickStyle(page, 'builtin:leaderboard.classic');
    await page.waitForSelector('[data-style="builtin:leaderboard.classic"][aria-pressed="true"]');
    await expectRequests('4 requests');
    await waitForBoard(EVERYONE);
  });

  it('draws the same board when the playback is opened again', async () => {
    const asks = (await leaderboardAsks(launched)).length;
    await reopenPlayback();
    await waitForBoard(EVERYONE);
    expect(await drawnPlayers(EVERYONE)).toEqual(EVERYONE);
    // What the API client kept answers: nothing is asked of the website again.
    expect((await leaderboardAsks(launched)).length).toBe(asks);
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await selectBoard();
  });

  it('shows the board of the layout after the studio is left within a moment of a change', async () => {
    await page.click('[data-segmented="leaderboard-order"] [data-value="pp"]');
    // Leaves before the delay of the live reload has passed.
    await reopenPlayback();
    await untilValue(board, (now) => now.order === 'pp', { timeoutMs: 20_000, intervalMs: 200 });
    await waitForBoard(EVERYONE);
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await selectBoard();
    await page.click('[data-segmented="leaderboard-order"] [data-value="score"]');
    await untilValue(board, (now) => now.order === 'score', { timeoutMs: 20_000, intervalMs: 200 });
  });

  it('tells the user when some requests failed, and the export too', async () => {
    await failLeaderboardRequests(launched, ['HR']);
    // A combination the board has not asked for: its two requests are new, and one fails.
    await page.click('[data-mod="HR"]');
    await page.click('[data-studio="leaderboard-add"]');
    await page.locator('.toast', { hasText: /leaderboard is incomplete/ }).waitFor({
      timeout: 20_000,
    });
    const job = await playerJob(page);
    expect(filteredBoard(job).incomplete).toBe(true);
    // The scores of the requests that answered are still listed.
    expect(filteredBoard(job).scores!.length).toBeGreaterThan(0);
  });

  it('logged no console errors', async () => {
    expect(launched.consoleErrors).toEqual([]);
  });
});

describeWithFfmpeg('an export of a leaderboard that is not complete', () => {
  it('warns that the board lacks scores, and draws', async () => {
    // The board of the test before is still the one the clip asks for: its failed request is kept.
    const job = quickJob(await playerJob(page), launched.tempDir, 'incomplete-board');
    expect(filteredBoard(job).incomplete).toBe(true);
    job.output.range = { start: 0, end: 500 };
    const queued = await invoke(page, 'export.enqueue', { job });
    const done = await exportEnd(page, queued.id);
    expect(done.error).toBeNull();
    expect(done.warnings?.join(' ')).toContain('The leaderboard is incomplete');
    await failLeaderboardRequests(launched, []);
  }, 300_000);
});
