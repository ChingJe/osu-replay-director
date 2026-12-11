// End-to-end checks of what a results card clip shows of the player's best scores, on a synthetic
// map and its replay with the osu! API answered by made-up data (see fake-online.ts). The three
// parts each start their own app, because each is answered by different made-up data:
//  - the Top plays list: it shows the player's best scores with this play among them by its pp; a
//    score is ticked off and on, a score's pp is typed (it moves up the list and this play's
//    place follows), and a score of its own is added; each change is written on the card and the
//    monitor draws the card differently, and one export writes a frame of the card with the
//    changes and one without. A style that shows the total pp of the player with this play (a
//    made-up pack) gets a Player row whose pp gain is worked out from exactly the scores the
//    list lists, and a typed pp gain wins over it. What the weighting and the list rules give
//    for every case is the unit tests' business: here the figures are checked against a formula
//    written out again in this file;
//  - the covers in front of the lines of the list, with the website's image host answered by
//    made-up pictures: a score whose cover the card downloaded shows it; a score whose cover
//    address the website named but the host did not serve, and a score with no address, show the
//    empty frame; the list asks for no picture itself; a cover typed for a score shows that
//    picture and not the website's; a long title is cut inside its own cell; a picture of the
//    list is saved;
//  - the Data section of a results card clip that draws no place on the map: with its Top plays
//    turned off the section's controls are disabled (they show the values the clip stores, and a
//    tip says why), and the values come back editable when Top plays is turned on again; with
//    two results cards, one with Top plays off, the other's section stays usable and an edit of
//    it reaches only that card; the boards of the website are asked for only by the cards that
//    draw a place.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { cardClipsOf, elementClipsOf } from '@ord/core/edit';
import type { SceneClip, TimelineEdit } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { solidPng } from '../test-support/images.ts';
import { scenePackFile } from '../test-support/scene-pack.ts';
import { drawnFrameHashes, exportFramesDir, extractFrame, runExport } from './export-run.ts';
import {
  coverAddress,
  fakeImageHost,
  fakeOnlineAnswers,
  leaderboardAsks,
  onlineAsks,
} from './fake-online.ts';
import type { FakeFilteredBoards } from './fake-online.ts';
import { waitForInspector } from './inspector.ts';
import { settledBox } from './layout.ts';
import { answerImportDialog, launchApp, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { openStudioWith } from './preview-setup.ts';
import { patchSavedProject, savedProject } from './saved.ts';
import { saveShot } from './shots.ts';
import {
  frameRange,
  openAutoStudio,
  openSyntheticReplayStudio,
  playerJob,
  quickJob,
} from './studio-elements.ts';
import { savedWhen, selectClipAndShow } from './timeline-parts.ts';

describe('the Top plays of a results card clip', () => {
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
    await page.waitForFunction(
      () => window.__ordTestPreview?.snapshot().exact === true,
      undefined,
      {
        timeout: 30_000,
      },
    );
    return (await page.evaluate(() => window.__ordTestPreview!.snapshot().hash))!;
  }

  /** The monitor's hash once it is other than `before` (a change is drawn on a frame after it). */
  function hashOtherThan(before: string): Promise<string> {
    return until(monitorHash, (hash) => hash !== before, { timeoutMs: 30_000 });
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
      await until(listedTitles, (titles) => titles.length === BEST.length);
      expect(await listedTitles()).toEqual(BEST.map(([title]) => title));
      expect(await page.$$eval(`${LISTED} input:checked`, (boxes) => boxes.length)).toBe(
        BEST.length,
      );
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
      await until(topPlaysOf, (own) => own?.edits['s:9000']?.shown === false);
      expect(await page.getAttribute(`${LISTED}[data-row="s:9000"]`, 'class')).toContain('is-off');
      const state = await listState();
      expect(state.pps).toEqual([null, 200, 60]);
      expect(state.place).toBe(expectedGain(state.pps, state.play).place);
      await hashOtherThan(plain);
      await page.click(`${LISTED}[data-row="s:9000"] input`);
      await until(topPlaysOf, (own) => own === undefined);
      // The card draws as it did before: a change that is taken back leaves no trace.
      await until(monitorHash, (hash) => hash === plain, { timeoutMs: 30_000 });
    });

    it('types a pp that moves the score up the list, and puts this play below it', async () => {
      await page.click(`${LISTED}[data-row="s:9002"] .studio-rows__name`);
      await page.waitForSelector(`${INSPECTOR} [data-field="top-pp"]`);
      await type('pp', '500');
      await until(topPlaysOf, (own) => own?.edits['s:9002']?.pp === 500);
      expect((await listedTitles())[0]).toBe('Fake Song Three');
      const state = await listState();
      expect(state.pps).toEqual([500, 300, 200]);
      expect(state.place).toBe(expectedGain(state.pps, state.play).place);
      await hashOtherThan(plain);
      await page.click(`${INSPECTOR} [data-studio="top-plays-reset-row"]`);
      await until(topPlaysOf, (own) => own === undefined);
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
      await until(topPlaysOf, (own) => {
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
      delete (
        cardClipsOf(original.timeline).find((entry) => entry.scene === 'results') as SceneClip
      ).topPlays;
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
      await page.click('[data-studio="import-style-pack"]');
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
      await until(printed, (value) => Math.abs(value - gain) > 0.5);
      const fewer = await listState();
      expect(Math.abs((await printed()) - expectedGain(fewer.pps, fewer.play).gain)).toBeLessThan(
        0.1,
      );
      // A typed gain wins over the worked out one, and a reset gives the worked out one back.
      await page.fill(GAIN, '12.5');
      await page.locator(GAIN).blur();
      await until(
        async () => (await resultsCard()).player,
        (player) => player?.ppGain === 12.5,
      );
      await page.click(`${INSPECTOR} [data-studio="player-reset-ppGain"]`);
      await until(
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
      const removed = await until(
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
      await until(
        async () => (await card()).player?.monthly,
        (monthly) => monthly?.[month] === 4321,
      );
      await saveShot(page, 'player-card-lists');
      // Giving the website's lists back leaves nothing on the card.
      await page.click(`${INSPECTOR} [data-studio="player-reset"]`);
      await until(
        async () => (await card()).player,
        (player) => player === undefined,
      );
      expect(launched.consoleErrors).toEqual([]);
    });
  });
});

describe('the covers of the Top plays list', () => {
  let launched: LaunchedApp;
  let page: Page;
  let picture: string;
  let imageRequests: () => Promise<string[]>;

  /** The best scores of the made-up player (fictional): a title and its pp, best first. */
  const BEST: readonly (readonly [string, number])[] = [
    ['Fake Song One', 300],
    ['Fake Song Two', 200],
    ['Fake Song Three', 60],
  ];
  const WEBSITE_GREEN: readonly number[] = [0, 200, 0];
  const TYPED_MAGENTA: readonly number[] = [255, 0, 255];
  const INSPECTOR = '[data-studio="inspector"]';
  const LIST = `${INSPECTOR} [data-studio="top-plays-list"]`;
  const LINE = (id: string): string => `${LIST} [data-row="${id}"]`;

  /** The colour (RGB) in the middle of the cover canvas of the line `id`; null while it has none painted. */
  function coverColour(id: string): Promise<number[] | null> {
    return page.evaluate((selector) => {
      const canvas = document.querySelector(`${selector} .studio-rows__cover canvas`);
      if (!(canvas instanceof HTMLCanvasElement) || canvas.width < 2) return null;
      const pixel = canvas
        .getContext('2d')!
        .getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1);
      return pixel.data[3] === 0 ? null : [...pixel.data].slice(0, 3);
    }, LINE(id));
  }

  /** Whether the line `id` shows the empty frame: no canvas and the frame's own class. */
  function isEmptyFrame(id: string): Promise<boolean> {
    return page.evaluate((selector) => {
      const cover = document.querySelector(`${selector} .studio-rows__cover`);
      if (cover === null) return false;
      return cover.classList.contains('is-empty') && cover.querySelector('canvas') === null;
    }, LINE(id));
  }

  beforeAll(async () => {
    launched = await launchApp();
    page = launched.page;
    await page.setViewportSize({ width: 1600, height: 900 });
    const folder = path.join(launched.tempDir, 'pictures');
    await mkdir(folder, { recursive: true });
    picture = path.join(folder, 'Cover.png');
    await writeFile(picture, solidPng(160, 90, [...TYPED_MAGENTA, 255] as never));
    await fakeOnlineAnswers(launched, { topPlays: BEST, covers: true });
    // The first score's cover is served; the second one's address is named but not served (a 404).
    imageRequests = await fakeImageHost(launched, {
      [coverAddress(0)]: solidPng(320, 120, [...WEBSITE_GREEN, 255] as never),
    });
    await openSyntheticReplayStudio(launched);
    await selectClipAndShow(page, '[data-clip="results"]');
    await waitForInspector(page);
    await page.waitForSelector(LIST);
  }, 240_000);

  afterAll(async () => {
    await launched?.close();
  });

  describe('the covers of the Top plays list of a results card clip', () => {
    it('shows the downloaded cover of a score, and the empty frame for the others', async () => {
      const colour = await until(
        () => coverColour('s:9000'),
        (found) => found !== null,
      );
      expect(colour).toEqual(WEBSITE_GREEN);
      expect(await isEmptyFrame('s:9001')).toBe(true);
      expect(await isEmptyFrame('s:9002')).toBe(true);
    });

    it('asks for nothing itself when it is scrolled and its lines are selected', async () => {
      const images = await imageRequests();
      const asks = await onlineAsks(launched);
      await page.evaluate((selector) => {
        const list = document.querySelector(selector)!;
        list.scrollTop = list.scrollHeight;
        list.scrollTop = 0;
      }, LIST);
      for (const id of ['s:9001', 's:9002', 's:9000'])
        await page.click(`${LINE(id)} .studio-rows__name`);
      await until(
        () => coverColour('s:9000'),
        (found) => found !== null,
      );
      expect(await imageRequests()).toEqual(images);
      expect(await onlineAsks(launched)).toEqual(asks);
    });

    it('shows a cover typed for a score, not the website’s', async () => {
      await page.click(`${LINE('s:9000')} .studio-rows__name`);
      await answerImportDialog(launched.app, [picture]);
      await page.click(`${INSPECTOR} [data-prop="topPlays:cover"] [data-asset-pick="cover"]`);
      const colour = await until(
        () => coverColour('s:9000'),
        (found) => found !== null && found[0] === TYPED_MAGENTA[0],
        { timeoutMs: 30_000 },
      );
      expect(colour).toEqual(TYPED_MAGENTA);
      // Filling the whole cell, like a website cover.
      const box = await page.locator(`${LINE('s:9000')} .studio-rows__cover canvas`).boundingBox();
      expect(box!.width).toBeCloseTo(20, 0);
      expect(box!.height).toBeCloseTo(14, 0);
    });

    it('cuts a long title in its own cell, short of the cover, the mods and the pp', async () => {
      const long = 'W'.repeat(15) + '長'.repeat(65);
      const field = `${INSPECTOR} [data-prop="topPlays:title"] [data-field="top-title"]`;
      await page.fill(field, long);
      await page.locator(field).blur();
      await until(
        () => page.textContent(`${LINE('s:9000')} .studio-rows__name`),
        (text) => (text ?? '').startsWith('WWWW'),
      );
      const boxes = await page.evaluate((selector) => {
        const line = document.querySelector(selector)!;
        const box = (name: string) => {
          const rect = line.querySelector(name)!.getBoundingClientRect();
          return { left: rect.left, right: rect.right };
        };
        const row = line.getBoundingClientRect();
        return {
          row: { left: row.left, right: row.right },
          cover: box('.studio-rows__cover'),
          name: box('.studio-rows__name'),
          origin: box('.studio-rows__origin'),
          value: box('.studio-rows__value'),
        };
      }, LINE('s:9000'));
      expect(boxes.cover.right).toBeLessThanOrEqual(boxes.name.left);
      expect(boxes.name.right).toBeLessThanOrEqual(boxes.origin.left);
      expect(boxes.origin.right).toBeLessThanOrEqual(boxes.value.left);
      expect(boxes.value.right).toBeLessThanOrEqual(boxes.row.right);
    });

    it('saves a picture of the list', async () => {
      await saveShot(page.locator(LIST), 'top-plays-covers');
    });
  });
});

describe('the Data section of a results card', () => {
  let launched: LaunchedApp;
  let page: Page;

  const INSPECTOR = '[data-studio="inspector"]';
  const ROW = (key: string): string => `${INSPECTOR} [data-prop="option:${key}"]`;
  const ORDER = `${INSPECTOR} [data-segmented="leaderboard-order"] button`;
  const SIZE = `${INSPECTOR} [data-segmented="leaderboard-size"] button`;
  const MODS = `${INSPECTOR} [data-segmented="leaderboard-mods-mode"] button`;
  const VARIANTS = ['hd', 'sd', 'pf'].map(
    (key) => `${INSPECTOR} [data-switch="leaderboard-${key}"]`,
  );
  const TOP_PLAYS = `${ROW('topPlays')} [role="switch"]`;
  const PLACE = `${INSPECTOR} [data-prop="player:place"] [data-field="player-place"]`;
  /** The Data keys a results card stores that these tests set. */
  const DATA_KEYS = ['order', 'boardSize', 'modsMode'] as const;

  const BEST: readonly (readonly [string, number])[] = [
    ['Fake Song One', 300],
    ['Fake Song Two', 200],
    ['Fake Song Three', 60],
  ];

  /** The records the website lists for the filters the boards test asks for (the mods they were set with). */
  const BOARDS: FakeFilteredBoards = {
    DT: [['Fake DT A', 300]],
    HR: [['Fake HR B', 250]],
  };

  /** The results cards of the saved project, in time order. */
  async function resultsCards(): Promise<SceneClip[]> {
    const { timeline } = (await savedProject(page)).project;
    return cardClipsOf(timeline).filter((card) => card.scene === 'results') as SceneClip[];
  }

  /** The Data keys the card `id` has stored. */
  async function dataKeysOf(id: string): Promise<Record<string, unknown>> {
    const card = (await resultsCards()).find((entry) => entry.id === id)!;
    return Object.fromEntries(DATA_KEYS.map((key) => [key, card.options[key]]));
  }

  /** Selects the results card `id` and waits for its inspector, drawn for it, with the Data section. */
  async function showCard(id: string): Promise<void> {
    await selectClipAndShow(page, `[data-clip="${id}"]`);
    await waitForInspector(page, id);
    await page.waitForSelector(ORDER);
  }

  /** Whether every control of the Data section that is in view is disabled (true), or none is (false); null when mixed. */
  async function dataDisabled(): Promise<boolean | null> {
    const states = await page.$$eval([ORDER, SIZE, MODS, ...VARIANTS].join(', '), (nodes) =>
      nodes.map((node) => (node as HTMLButtonElement).disabled),
    );
    expect(states.length).toBeGreaterThan(0);
    return states.every(Boolean) ? true : states.some(Boolean) ? null : false;
  }

  /** The value (the pressed choice) of a segmented control's buttons. */
  function choiceOf(selector: string): Promise<string | null> {
    return page.$$eval(
      selector,
      (nodes) =>
        nodes
          .find((node) => node.getAttribute('aria-checked') === 'true')
          ?.getAttribute('data-value') ?? null,
    );
  }

  /** Moves the pointer onto the middle of `selector` and reads the tip that shows. */
  async function tipOf(selector: string): Promise<string> {
    const box = await settledBox(page.locator(selector));
    await page.mouse.move(box.x - 40, box.y - 40);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
    const tip = page.locator('.tooltip.is-open');
    await tip.waitFor({ timeout: 5000 });
    return (await tip.textContent()) ?? '';
  }

  /** Turns the selected card's Top plays on or off and waits until the card stores it. */
  async function setTopPlays(id: string, on: boolean): Promise<void> {
    const state = await page.getAttribute(TOP_PLAYS, 'aria-checked');
    if (state !== String(on)) await page.click(TOP_PLAYS);
    await until(
      async () => (await resultsCards()).find((card) => card.id === id)!.options.topPlays,
      (value) => value === on,
    );
    await waitForInspector(page, id);
  }

  beforeAll(async () => {
    launched = await launchApp();
    page = launched.page;
    await page.setViewportSize({ width: 1600, height: 900 });
    await fakeOnlineAnswers(launched, { topPlays: BEST, boards: BOARDS });
    await openSyntheticReplayStudio(launched);
  }, 240_000);

  afterAll(async () => {
    await launched?.close();
  });

  describe('the Data section of a results card that draws no place', () => {
    let first = '';
    let second = '';
    let kept: Record<string, unknown> = {};

    it('is usable while the card lists the best scores, and greyed out with its values when Top plays is off', async () => {
      first = (await resultsCards())[0]!.id;
      await showCard(first);
      expect(await dataDisabled()).toBe(false);
      // Values that are not the defaults, with the mods choice that has the variant switches.
      await page.click(`${ORDER}[data-value="score"]`);
      await page.click(`${SIZE}[data-value="50"]`);
      await page.click(`${MODS}[data-value="replay"]`);
      kept = await until(
        () => dataKeysOf(first),
        (keys) =>
          keys.order === 'score' && keys.boardSize !== undefined && keys.modsMode === 'replay',
      );
      await until(
        () => page.$$eval(VARIANTS[0]!, (nodes) => nodes.length),
        (count) => count === 1,
      );

      await setTopPlays(first, false);
      await until(dataDisabled, (state) => state === true);
      // The card still shows what it stores.
      expect(await choiceOf(ORDER)).toBe('score');
      expect(await choiceOf(SIZE)).toBe('50');
      expect(await choiceOf(MODS)).toBe('replay');
      expect(await dataKeysOf(first)).toEqual(kept);
      const tip = await tipOf(ROW('order'));
      expect(tip).toContain('draws no place on the map');
      expect(tip).toContain('stay with the clip');
      await saveShot(page, 'results-data-off');
    });

    it('comes back editable with the same values when Top plays is turned on again', async () => {
      await setTopPlays(first, true);
      await until(dataDisabled, (state) => state === false);
      expect(await choiceOf(ORDER)).toBe('score');
      expect(await dataKeysOf(first)).toEqual(kept);
      await page.click(`${ORDER}[data-value="pp"]`);
      await until(
        () => dataKeysOf(first),
        (keys) => keys.order === 'pp',
      );
      // Back to the values the next tests expect.
      await page.click(`${ORDER}[data-value="score"]`);
      await until(
        () => dataKeysOf(first),
        (keys) => keys.order === 'score',
      );
    });

    it('greys out the Place row of the card, and keeps what was typed in it', async () => {
      await page.waitForSelector(PLACE);
      expect(await page.isDisabled(PLACE)).toBe(false);
      await page.fill(PLACE, '7');
      await page.locator(PLACE).blur();
      await until(
        async () => (await resultsCards()).find((card) => card.id === first)!.player?.place,
        (place) => place === 7,
      );
      await setTopPlays(first, false);
      await until(
        () => page.isDisabled(PLACE),
        (disabled) => disabled,
      );
      expect(await page.inputValue(PLACE)).toBe('7');
      expect(await tipOf(`${INSPECTOR} [data-prop="player:place"]`)).toContain('draws no place');
      await setTopPlays(first, true);
      await until(
        () => page.isDisabled(PLACE),
        (disabled) => !disabled,
      );
      expect(await page.inputValue(PLACE)).toBe('7');
    });

    it('is judged for each card alone: with two results cards, the other one’s Data stays usable', async () => {
      await page.keyboard.press('Control+KeyK');
      const split = await savedWhen(
        page,
        (timeline) => cardClipsOf(timeline).filter((card) => card.scene === 'results').length === 2,
      );
      [first, second] = cardClipsOf(split)
        .filter((card) => card.scene === 'results')
        .map((card) => card.id) as [string, string];
      await showCard(first);
      await setTopPlays(first, false);
      await until(dataDisabled, (state) => state === true);
      await showCard(second);
      await until(dataDisabled, (state) => state === false);
      const firstBefore = await dataKeysOf(first);
      await page.click(`${ORDER}[data-value="pp"]`);
      await until(
        () => dataKeysOf(second),
        (keys) => keys.order === 'pp',
      );
      expect(await dataKeysOf(first)).toEqual(firstBefore);
      await showCard(first);
      await until(dataDisabled, (state) => state === true);
      expect(await choiceOf(ORDER)).toBe('score');
    });
  });

  /** Applies `edit` to the open studio as the user's controls do; fails when it is refused. */
  async function applyEdit(edit: TimelineEdit): Promise<void> {
    const refused = await page.evaluate((applied) => window.__ordTestEdit!(applied), edit);
    if (refused !== null) throw new Error(`The edit ${edit.op} was refused: ${refused}`);
  }

  /** Gives the card `id` the custom mods filter `combos` (its own Data, as an edit that reaches only it). */
  async function filterCard(id: string, combos: string): Promise<void> {
    for (const option of [
      { key: 'modsMode', value: 'custom' },
      { key: 'modsCombos', value: combos },
    ]) {
      await applyEdit({ op: 'setLook', clips: [id], option });
    }
  }

  /** How many board marks the clip `id` has on the time line. */
  function markCount(id: string): Promise<number> {
    return page.$$eval(`[data-clip="${id}"] .tl-clip__board`, (nodes) => nodes.length);
  }

  describe('the boards of results cards', () => {
    it('are asked of the website for a card that draws a place, and not for one that does not', async () => {
      const [first, second] = (await resultsCards()).map((card) => card.id) as [string, string];
      await showCard(first);
      await setTopPlays(first, false);
      await showCard(second);
      await setTopPlays(second, true);
      await until(
        () => Promise.all([markCount(first), markCount(second)]),
        ([off, on]) => off === 0 && on === 1,
      );
      const before = (await leaderboardAsks(launched)).length;
      // The card that draws no place gets a board of its own: nothing asks the website for it.
      await filterCard(first, 'DT');
      // The other card's board is asked for after it (one load takes every board that is missing).
      await filterCard(second, 'HR');
      await until(
        async () => (await leaderboardAsks(launched)).slice(before),
        (asked) => asked.includes('HR'),
      );
      const asked = (await leaderboardAsks(launched)).slice(before);
      expect(asked.filter((mods) => mods.includes('DT') || mods.includes('NC'))).toEqual([]);
      // Each card is its own: the first's Data holds what was set, the second's the other.
      expect((await resultsCards()).map((card) => card.options.modsCombos)).toEqual(['DT', 'HR']);

      // The card draws its place again: its board is asked for as usual.
      await showCard(first);
      await setTopPlays(first, true);
      await until(
        async () => (await leaderboardAsks(launched)).slice(before),
        (now) => now.includes('DT'),
      );
      await until(
        () => markCount(first),
        (count) => count === 1,
      );
      expect(await markCount(second)).toBe(1);
    });
  });

  /**
   * Gives the results cards of the saved project the custom filters `filters` (one for each, in time
   * order) with Top plays on or off as `bestScores` says, opens the play again and returns the
   * filters the website was asked for since.
   */
  async function askedAtStart(
    filters: readonly string[],
    bestScores: readonly boolean[],
  ): Promise<string[]> {
    const before = (await leaderboardAsks(launched)).length;
    // Back to the library, the saved project patched, and the replay played and opened in the studio.
    await page.click('[data-tip="Back to the library"]');
    await page.waitForSelector('#detail [data-replay] [data-action="play-replay"]');
    await patchSavedProject(page, (project) => {
      const cards = cardClipsOf(project.timeline).filter((card) => card.scene === 'results');
      cards.forEach((card, index) => {
        card.options = {
          ...card.options,
          modsMode: 'custom',
          modsCombos: filters[index]!,
          topPlays: bestScores[index]!,
        };
      });
    });
    await page.click('#detail [data-replay] [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (now) => now.playing);
    await page.keyboard.press('Space');
    await waitForPlayback(page, (now) => !now.playing);
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    // The preview's data is made and the studio has followed the project by now.
    await waitForPreviewData();
    return (await leaderboardAsks(launched)).slice(before);
  }

  /** Waits until the studio has had time to ask for what its project needs (its timeline is drawn). */
  async function waitForPreviewData(): Promise<void> {
    await page.waitForSelector('[data-clip] .tl-clip__label');
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
  }

  describe('the boards asked for when a project is opened', () => {
    it('are those of the cards that draw their place, and not of one that draws none', async () => {
      // Two filters the website has not been asked for yet: EZ for the card with no best scores.
      const asked = await askedAtStart(['EZ', 'FL'], [false, true]);
      await until(
        async () => (await leaderboardAsks(launched)).some((mods) => mods.includes('FL')),
        (asking) => asking,
      );
      const now = (await leaderboardAsks(launched)).filter((mods) => /FL|EZ/.test(mods));
      expect(now.some((mods) => mods.includes('FL'))).toBe(true);
      expect(now.filter((mods) => mods.includes('EZ'))).toEqual([]);
      expect(asked).not.toContain('EZ');
    });
  });

  describe('the boards asked for when an Auto project is opened', () => {
    it('are those of no card: an Auto play has no place on the map', async () => {
      const auto = await launchApp();
      try {
        await fakeOnlineAnswers(auto, { topPlays: BEST, boards: BOARDS });
        await openAutoStudio(auto);
        const autoPage = auto.page;
        const before = (await leaderboardAsks(auto)).length;
        await openStudioWith(
          autoPage,
          false,
          () => undefined,
          (project) => {
            for (const card of cardClipsOf(project.timeline)) {
              card.options = { ...card.options, modsMode: 'custom', modsCombos: 'EZ' };
            }
            // The leaderboard draws its board in any play: the control of what the cards do not ask.
            for (const clip of elementClipsOf(project.timeline)) {
              if (clip.type !== 'leaderboard') continue;
              clip.options = { ...clip.options, modsMode: 'custom', modsCombos: 'FL' };
            }
          },
        );
        await autoPage.waitForSelector('[data-clip] .tl-clip__label');
        await until(
          async () =>
            (await leaderboardAsks(auto)).slice(before).some((mods) => mods.includes('FL')),
          (asked) => asked,
        );
        await autoPage.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
            ),
        );
        expect(
          (await leaderboardAsks(auto)).slice(before).filter((mods) => mods.includes('EZ')),
        ).toEqual([]);
      } finally {
        await auto.close();
      }
    }, 240_000);
  });
});
