// End-to-end check of the Top plays list of a results card clip, on a synthetic map and its replay
// with the osu! API answered by made-up data (see fake-online.ts): the list shows the player's best
// scores with this play among them by its pp; a score is ticked off and on, a score's pp is typed
// (it moves up the list and this play's place follows), and a score of its own is added; each
// change is written on the card and the monitor draws the card differently, and one export writes
// a frame of the card with the changes and one without. A style that shows the total pp of the
// player with this play (a made-up pack) gets a Player row whose pp gain is worked out from
// exactly the scores the list lists, and a typed pp gain wins over it.
// What the weighting and the list rules give for every case is the unit tests' business: here
// the figures are checked against a formula written out again in this file.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { cardClipsOf } from '@ord/core/edit';
import type { SceneClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { scenePackFile } from '../test-support/scene-pack.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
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
import { savedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import { frameRange, openSyntheticReplayStudio, playerJob, quickJob } from './studio-elements.ts';
import { selectClipAndShow } from './timeline-parts.ts';
import { chooseStyleMenuItem } from './style-menu.ts';

let launched: LaunchedApp;
let page: Page;

/** The best scores of the made-up player (fictional): a title and its pp, best first. */
const BEST: readonly (readonly [string, number])[] = [
  ['Fake Song One', 300],
  ['Fake Song Two', 200],
  ['Fake Song Three', 60],
];
/** The made-up plays per month of the website (`YYYY-MM`, a count), oldest first. */
const MONTHLY: readonly (readonly [string, number])[] = [
  ['2026-09', 120],
  ['2026-10', 340],
  ['2026-11', 90],
];
const INSPECTOR = '[data-studio="inspector"]';
const LIST = `${INSPECTOR} [data-studio="top-plays-list"]`;
/** The rows of the scores (this play's own row is listed apart). */
const LISTED = `${LIST} [data-row]:not([data-row="live"])`;
const PACK_ID = 'example:results.gain';
const GAIN = `${INSPECTOR} [data-prop="player:ppGain"] [data-field="player-ppGain"]`;

/** The results card clip of the saved project. */
async function resultsCard(): Promise<SceneClip> {
  const { timeline } = (await savedProject(page)).project;
  return cardClipsOf(timeline).find((card) => card.scene === 'results')! as SceneClip;
}

/** The best scores the saved results card has changes for. */
async function topPlaysOf(): Promise<SceneClip['topPlays']> {
  return (await resultsCard()).topPlays;
}

/** The titles the list shows, top to bottom. */
function listedTitles(): Promise<string[]> {
  return page.$$eval(`${LISTED} .studio-rows__name`, (nodes) =>
    nodes.map((node) => (node.firstChild?.textContent ?? '').trim()),
  );
}

/** What the list says now: each score's pp (null for one left off), and this play's pp and place. */
async function listState(): Promise<{ pps: (number | null)[]; play: number; place: number }> {
  const rows = await page.$$eval(`${LIST} [data-row]`, (nodes) =>
    nodes.map((node) => ({
      live: node.getAttribute('data-row') === 'live',
      off: node.classList.contains('is-off'),
      pp: Number(node.querySelector('.studio-rows__value')?.textContent),
      place: Number(node.querySelector('.studio-rows__place')?.textContent),
    })),
  );
  const live = rows.find((row) => row.live)!;
  return {
    pps: rows.filter((row) => !row.live).map((row) => (row.off ? null : row.pp)),
    play: live.pp,
    place: live.place,
  };
}

/**
 * The weighted pp of the scores `pps`, best first, as the website counts them: the first in full
 * and each next one 0.95 of the one before (written out here on purpose, apart from the app's).
 */
function weighted(pps: readonly number[]): number {
  return pps.reduce((sum, pp, at) => sum + pp * 0.95 ** at, 0);
}

/** The place and the pp gain of a play of `play` pp among the listed scores `pps`. */
function expectedGain(
  pps: readonly (number | null)[],
  play: number,
): { place: number; gain: number } {
  const listed = pps.filter((pp): pp is number => pp !== null).sort((a, b) => b - a);
  const above = listed.filter((pp) => pp >= play).length;
  const gain =
    weighted([...listed.slice(0, above), play, ...listed.slice(above)]) - weighted(listed);
  return { place: above + 1, gain };
}

/** Selects the results card and has its inspector (with the list) and its picture drawn. */
async function showResults(): Promise<void> {
  await selectClipAndShow(page, '[data-clip="results"]');
  await waitForInspector(page);
  await page.waitForSelector(LIST);
  await page.waitForSelector('[data-studio="monitor"][data-scene="Results"]');
}

/** The monitor's picture hash once it is exact. */
async function monitorHash(): Promise<string> {
  await page.waitForFunction(() => window.__ordTestPreview?.snapshot().exact === true, undefined, {
    timeout: 30_000,
  });
  return (await page.evaluate(() => window.__ordTestPreview!.snapshot().hash))!;
}

/** The monitor's hash once it is other than `before` (a change is drawn on a frame after it). */
function hashOtherThan(before: string): Promise<string> {
  return untilValue(monitorHash, (hash) => hash !== before, { timeoutMs: 30_000 });
}

/** Types `text` into the field `name` of the selected score and commits it. */
async function type(name: 'title' | 'pp', text: string): Promise<void> {
  const field = `${INSPECTOR} [data-prop="topPlays:${name}"] [data-field="top-${name}"]`;
  await page.fill(field, text);
  await page.locator(field).blur();
}

beforeAll(async () => {
  launched = await launchApp();
  page = launched.page;
  await hashDrawnFrames(page);
  await page.setViewportSize({ width: 1600, height: 900 });
  await fakeOnlineAnswers(launched, {
    topPlays: BEST,
    profile: { badges: ['Fake Badge A', 'Fake Badge B'], monthly: MONTHLY },
  });
  await openSyntheticReplayStudio(launched);
}, 240_000);

afterAll(async () => {
  await launched?.close();
});

describeWithFfmpeg('the Top plays of a results card clip', () => {
  let plain = '';

  it('lists the best scores of the website with this play among them by its pp', async () => {
    await showResults();
    await untilValue(listedTitles, (titles) => titles.length === BEST.length);
    expect(await listedTitles()).toEqual(BEST.map(([title]) => title));
    expect(await page.$$eval(`${LISTED} input:checked`, (boxes) => boxes.length)).toBe(BEST.length);
    expect(await topPlaysOf()).toBeUndefined();
    const live = `${LIST} [data-row="live"]`;
    expect(await page.isDisabled(`${live} input`)).toBe(true);
    const state = await listState();
    expect(state.pps).toEqual(BEST.map(([, pp]) => pp));
    expect(state.place).toBe(expectedGain(state.pps, state.play).place);
    expect(await page.textContent(`${LIST} [data-row="live"] .studio-rows__name`)).toBe(
      'This play',
    );
    plain = await monitorHash();
  });

  it('leaves a score off with its tick, and lists it again', async () => {
    await page.click(`${LISTED}[data-row="s:9000"] input`);
    await untilValue(topPlaysOf, (own) => own?.edits['s:9000']?.shown === false);
    expect(await page.getAttribute(`${LISTED}[data-row="s:9000"]`, 'class')).toContain('is-off');
    const state = await listState();
    expect(state.pps).toEqual([null, 200, 60]);
    expect(state.place).toBe(expectedGain(state.pps, state.play).place);
    await hashOtherThan(plain);
    await page.click(`${LISTED}[data-row="s:9000"] input`);
    await untilValue(topPlaysOf, (own) => own === undefined);
    // The card draws as it did before: a change that is taken back leaves no trace.
    await untilValue(monitorHash, (hash) => hash === plain, { timeoutMs: 30_000 });
  });

  it('types a pp that moves the score up the list, and puts this play below it', async () => {
    await page.click(`${LISTED}[data-row="s:9002"] .studio-rows__name`);
    await page.waitForSelector(`${INSPECTOR} [data-field="top-pp"]`);
    await type('pp', '500');
    await untilValue(topPlaysOf, (own) => own?.edits['s:9002']?.pp === 500);
    expect((await listedTitles())[0]).toBe('Fake Song Three');
    const state = await listState();
    expect(state.pps).toEqual([500, 300, 200]);
    expect(state.place).toBe(expectedGain(state.pps, state.play).place);
    await hashOtherThan(plain);
    await page.click(`${INSPECTOR} [data-studio="top-plays-reset-row"]`);
    await untilValue(topPlaysOf, (own) => own === undefined);
    expect(await listedTitles()).toEqual(BEST.map(([title]) => title));
  });

  it('adds a score of its own, which is listed by its pp', async () => {
    const before = await listState();
    await page.click(`${INSPECTOR} [data-studio="top-plays-add"]`);
    await page.waitForSelector(`${INSPECTOR} [data-field="top-title"]`);
    // The score starts with this play's pp, right below it: the place of the play stays.
    expect(await page.textContent('.toast .msg:has-text("Added.")')).toBe(
      `Added. This play’s place among the top plays stays #${before.place}.`,
    );
    await type('title', 'Added Song');
    await type('pp', '250');
    // What is typed for the added score is kept with the typed values of the other scores.
    await untilValue(topPlaysOf, (own) => {
      const typed = own?.added[0] === undefined ? undefined : own.edits[`a:${own.added[0].id}`];
      return typed?.title === 'Added Song' && typed.pp === 250;
    });
    expect(await listedTitles()).toEqual([
      'Fake Song One',
      'Added Song',
      'Fake Song Two',
      'Fake Song Three',
    ]);
    expect(await page.locator(LISTED).nth(1).locator('.studio-rows__origin').textContent()).toBe(
      'NM',
    );
    const state = await listState();
    expect(state.pps).toEqual([300, 250, 200, 60]);
    expect(state.place).toBe(expectedGain(state.pps, state.play).place);
    await hashOtherThan(plain);
    await saveShot(page, 'top-plays-inspector');
  });

  it('reaches the frames an export writes', async () => {
    const job = await playerJob(page);
    const card = cardClipsOf(job.timeline).find((entry) => entry.scene === 'results')!;
    expect(card.topPlays?.added).toHaveLength(1);
    // A moment of the card once it has appeared (the first seconds are its entrance).
    const range = frameRange(card.start + 2800, card.start + 3100);
    const out = path.join(launched.tempDir, 'out');
    const changed = await runExport(page, quickJob(job, out, 'changed', range));
    expect(changed.error).toBeNull();
    const original = structuredClone(job);
    delete (cardClipsOf(original.timeline).find((entry) => entry.scene === 'results') as SceneClip)
      .topPlays;
    const without = await runExport(page, quickJob(original, out, 'without', range));
    expect(without.error).toBeNull();
    const hashes = {
      changed: await drawnFrameHashes(page, changed),
      without: await drawnFrameHashes(page, without),
    };
    expect(hashes.changed.length).toBeGreaterThan(5);
    expect(hashes.changed.length).toBe(hashes.without.length);
    expect(hashes.changed.every((hash, at) => hash !== hashes.without[at])).toBe(true);
    await mkdir(exportFramesDir('top-plays'), { recursive: true });
    for (const [name, item] of [
      ['changed', changed],
      ['without', without],
    ] as const) {
      extractFrame(
        path.join(out, item.fileName ?? name),
        0.15,
        path.join(exportFramesDir('top-plays'), `${name}.png`),
      );
    }
  });

  it('works the pp gain out from the scores listed, and lets a typed one win', async () => {
    const file = path.join(launched.tempDir, 'gain.ordstyle');
    await writeFile(file, scenePackFile('results', { name: 'gain', gain: true }));
    await answerImportDialog(launched.app, [file]);
    await chooseStyleMenuItem(page, 'import-style-pack');
    await page.waitForSelector('dialog[data-dialog="style-pack-install"][open]');
    await page.click('dialog[data-dialog="style-pack-install"] [data-action="confirm"]');
    await page.waitForSelector(`[data-style="${PACK_ID}"][aria-pressed="true"]`);
    await page.waitForSelector(GAIN);
    // The scores are the card's (300, 250, 200, 60) with this play among them.
    const state = await listState();
    const { gain } = expectedGain(state.pps, state.play);
    // The row prints the gain to two decimals and the list this play's pp to one: a tenth of a
    // pp is the most they can be apart.
    const printed = async (): Promise<number> =>
      Number((await page.getAttribute(GAIN, 'placeholder'))!.replace(/,/g, ''));
    expect(Math.abs((await printed()) - gain)).toBeLessThan(0.1);
    // Taking a score off the list changes the gain, as it changes the card.
    await page.click(`${LISTED}[data-row="s:9000"] input`);
    await untilValue(printed, (value) => Math.abs(value - gain) > 0.5);
    const fewer = await listState();
    expect(Math.abs((await printed()) - expectedGain(fewer.pps, fewer.play).gain)).toBeLessThan(
      0.1,
    );
    // A typed gain wins over the worked out one, and a reset gives the worked out one back.
    await page.fill(GAIN, '12.5');
    await page.locator(GAIN).blur();
    await untilValue(
      async () => (await resultsCard()).player,
      (player) => player?.ppGain === 12.5,
    );
    await page.click(`${INSPECTOR} [data-studio="player-reset-ppGain"]`);
    await untilValue(
      async () => (await resultsCard()).player,
      (player) => player === undefined,
    );
  });

  it('takes a badge off a player card and changes the plays of a month', async () => {
    await selectClipAndShow(page, '[data-clip="player-card"]');
    await waitForInspector(page);
    const badges = '[data-studio="player-badges"] .player-badge';
    await page.waitForSelector(badges);
    expect(await page.locator(badges).count()).toBe(2);
    const card = async (): Promise<SceneClip> =>
      cardClipsOf((await savedProject(page)).project.timeline).find(
        (entry) => entry.scene === 'playerCard',
      )! as SceneClip;
    // The cross shows while the pointer is over the badge.
    await page.hover(`${badges}:first-child`);
    await page.click(`${badges}:first-child [data-studio="player-badge-remove"]`);
    const removed = await untilValue(
      async () => (await card()).player?.badges?.removed,
      (list) => list?.length === 1,
    );
    expect(removed![0]).toContain('/profile-badges/fake-0.png');
    expect(await page.locator(badges).count()).toBe(1);
    // A month of the grid takes a count of its own; the website's count is the hint.
    const cell = page.locator('[data-studio="player-months"] input').first();
    const month = (await cell.getAttribute('data-field'))!.replace('player-monthly-', '');
    await cell.fill('4321');
    await cell.blur();
    await untilValue(
      async () => (await card()).player?.monthly,
      (monthly) => monthly?.[month] === 4321,
    );
    await saveShot(page, 'player-card-lists');
    // Giving the website's lists back leaves nothing on the card.
    await page.click(`${INSPECTOR} [data-studio="player-reset"]`);
    await untilValue(
      async () => (await card()).player,
      (player) => player === undefined,
    );
    expect(launched.consoleErrors).toEqual([]);
  });
});
