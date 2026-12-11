// End-to-end checks of what a leaderboard lists, on a synthetic map and its replay with the osu!
// API answered by made-up data (see fake-online.ts); the three parts each start their own app,
// because each is answered by different made-up data and plays a different library:
//  - "Scores from" on a leaderboard clip, of what only the running application shows: with three
//    replays of the map in the library (the one played and two of other players), the Data
//    section's Local and Both list the other replays (read from the library through its IPC) in
//    the Rows list and in the playback, the website is asked for nothing for Local, and the export
//    job keeps the replays' values and draws a frame with them. What a board lists, ranks and
//    edits is proved by the unit tests of the board pool and the widgets;
//  - a leaderboard on a beatmap the website gives no pp for (loved, qualified): a new leaderboard
//    ranks by pp by default, and falls back to the total score then; with pp in the answers it is
//    by pp, unless the pp of the play itself cannot be worked out, so that board is by score too;
//  - how many scores a leaderboard lists (its Leaderboard size, 50 or 100) and where the play
//    stands among them: the play's place is its position among the first N scores the API gave,
//    and only a play below every one of them, on a board that came back full, has no rank. The
//    first part reads the values the playback draws while the inspector changes the size; the
//    second draws Arc at three states in both sizes. The pictures go to `test-results/e2e` (and
//    `ORD_E2E_SHOTS_DIR`).
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { BUILTIN_STYLES, defaultOptions } from '@ord/core';
import type { ExportJob } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { ElementClip } from '@ord/core/edit';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeZip } from '../test-support/archives.ts';
import { describeWithFfmpeg } from '../test-support/ffmpeg.ts';
import { makePng } from '../test-support/images.ts';
import { drawnFrameHashes, exportFramesDir, extractFrame, runExport } from './export-run.ts';
import { fakeOnlineAnswers, onlineAsks } from './fake-online.ts';
import { waitForInspector } from './inspector.ts';
import { answerImportDialog, launchApp, screenshotDir, until } from './launch.ts';
import type { LaunchedApp } from './launch.ts';
import { waitForPlayback } from './player.ts';
import { onFrameGrid, playStart, previewPixels, waitForPreview } from './preview-rig.ts';
import { launchWithLongMap, openStudioWith } from './preview-setup.ts';
import { savedProject } from './saved.ts';
import type { SavedProjectData } from './saved.ts';
import {
  playerJob,
  quickJob,
  savedClipIdsOfType,
  savedElementClips,
  selectClip,
} from './studio-elements.ts';
import { clickTrackWav, syntheticOsuFile } from './synthetic-map.ts';
import { autoReplayFile, syntheticReplayFile } from './synthetic-replay.ts';

describe('where a leaderboard clip takes its scores from', () => {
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
    await fakeOnlineAnswers(launched, {
      players: WEBSITE.map((name, at) => [name, 400 - at * 50]),
    });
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
});

describe('the order of a new leaderboard on scores with and without pp', () => {
  let launched: LaunchedApp;
  let page: Page;

  const OSU_TEXT = syntheticOsuFile('click.wav');

  /** Plays the synthetic replay and pauses it: the playback draws the leaderboard of its project. */
  async function playSyntheticReplay(): Promise<void> {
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
    await page.waitForSelector('#detail [data-replay]');
    await page.click('#detail [data-replay] [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (now) => now.playing);
    await page.keyboard.press('Space');
    await waitForPlayback(page, (now) => !now.playing);
  }

  describe.each([
    { name: 'without pp', withoutPp: true, playPpFails: false, order: 'score' },
    { name: 'with pp', withoutPp: false, playPpFails: false, order: 'pp' },
    { name: 'with pp for a play without one', withoutPp: false, playPpFails: true, order: 'score' },
  ])('a new leaderboard on scores $name', ({ withoutPp, playPpFails, order }) => {
    beforeAll(async () => {
      launched = await launchApp();
      page = launched.page;
      await page.setViewportSize({ width: 1600, height: 900 });
      await fakeOnlineAnswers(launched, { withoutPp, playPpFails });
    }, 120_000);

    afterAll(async () => {
      await launched?.close();
    });

    it(`ranks by ${order}, in the order of the website's scores`, async () => {
      await playSyntheticReplay();
      const state = await waitForPlayback(page, (now) => now.leaderboard != null);
      expect(state.leaderboard!.order).toBe(order);
      // The made-up players are best first by pp and by total score alike.
      expect(state.leaderboard!.players).toEqual([
        'Fake Rival A',
        'Fake Rival B',
        'Fake Rival C',
        'Fake Rival D',
        'Fake Rival E',
        'Fake Rival F',
      ]);
    }, 180_000);
  });
});

describe('the size of a leaderboard and the play’s place in it', () => {
  /** Fifty players far above the play and fifty far below its later pp, best first (fictional). */
  const FULL_BOARD: readonly (readonly [string, number])[] = [
    ...Array.from(
      { length: 50 },
      (_, index) => [`Fake Rival ${String(index + 1).padStart(3, '0')}`, 2000 - index] as const,
    ),
    ...Array.from(
      { length: 50 },
      (_, index) => [`Fake Rival ${String(index + 51).padStart(3, '0')}`, 50 - index] as const,
    ),
  ];

  const OSU_TEXT = syntheticOsuFile('click.wav');
  const SIZE = '[data-segmented="leaderboard-size"]';

  /** Imports the synthetic set and its replay into the app `launched`, and opens the replay's playback. */
  async function importAndPlay(launched: LaunchedApp): Promise<void> {
    const { page } = launched;
    const picked = path.join(launched.tempDir, 'picked');
    await mkdir(picked, { recursive: true });
    const set = path.join(picked, 'Synthetic Artist - Synthetic Song.osz');
    const replay = path.join(picked, 'Synthetic Player - Synthetic Song.osr');
    await writeFile(
      set,
      makeZip([
        { name: 'Synthetic Artist - Synthetic Song (Test Mapper) [Auto Test].osu', data: OSU_TEXT },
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
  }

  /** Plays the replay of the library and pauses it where its pp is at least `pp` (0: at once). */
  async function playUntil(page: Page, pp: number): Promise<void> {
    await page.click('#detail [data-replay] [data-action="play-replay"]');
    await page.waitForSelector('.playback[data-state="ready"]', { timeout: 60_000 });
    await waitForPlayback(page, (now) => now.playing);
    await waitForPlayback(page, (now) => (now.widgets?.pp.current ?? 0) >= pp);
    await page.keyboard.press('Space');
    await waitForPlayback(page, (now) => !now.playing);
  }

  /** What the paused playback draws of the leaderboard: its rows and the play's rank. */
  async function drawn(page: Page, rows: number) {
    const state = await waitForPlayback(
      page,
      (now) => now.widgets?.leaderboard?.rows.length === rows,
      30_000,
    );
    const frame = state.widgets!;
    return { board: frame.leaderboard!, pp: frame.pp.current ?? 0 };
  }

  /** Opens the studio on the playback and selects the leaderboard's clip. */
  async function openInspector(page: Page): Promise<void> {
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.playback[data-studio]');
    await selectClip(page, (await savedClipIdsOfType(page, 'leaderboard'))[0]!);
  }

  /** Chooses `size` in the inspector and waits for the playback to list that many scores. */
  async function chooseSize(page: Page, size: 50 | 100): Promise<void> {
    await page.click(`${SIZE} [data-value="${size}"]`);
    await waitForPlayback(page, (now) => now.leaderboard?.size === size);
  }

  /** Leaves the studio for the library and plays the replay again, paused where its pp is `pp`. */
  async function reopen(page: Page, pp: number): Promise<void> {
    await page.click('[data-tip="Back to the library"]');
    await page.waitForSelector('#detail [data-replay] [data-action="play-replay"]');
    await playUntil(page, pp);
  }

  describe('the number of scores a leaderboard lists', () => {
    let launched: LaunchedApp;
    let page: Page;

    beforeAll(async () => {
      launched = await launchApp();
      page = launched.page;
      await page.setViewportSize({ width: 1600, height: 900 });
      await fakeOnlineAnswers(launched, { players: FULL_BOARD });
      await importAndPlay(launched);
    }, 180_000);

    afterAll(async () => {
      await launched?.close();
    });

    it('lists 100 by default: the play is above the fifty low scores, at place 51 of 101 rows', async () => {
      await playUntil(page, 60);
      const { board, pp } = await drawn(page, 101);
      expect(pp).toBeGreaterThanOrEqual(60);
      expect(board.liveRank).toBe(51);
      expect(board.rows.findIndex((row) => row.live)).toBe(50);
      expect(board.rows.at(-1)!.username).toBe('Fake Rival 100');
      await openInspector(page);
      expect(await page.getAttribute(`${SIZE} [data-value="100"]`, 'aria-checked')).toBe('true');
      expect(
        await page.$$eval(`${SIZE} [data-value]`, (buttons) =>
          buttons.map((button) => button.getAttribute('data-value')),
        ),
      ).toEqual(['50', '100']);
    });

    it('lists the first 50 scores in size 50: the play is below all of them and has no rank', async () => {
      await chooseSize(page, 50);
      // The choice is kept in the leaderboard's options, and the scores the API gave are all still
      // there (the size is applied when the board is drawn).
      const stored = (await savedElementClips(page)).find((clip) => clip.type === 'leaderboard')!;
      expect(stored.options.boardSize).toBe('50');
      expect(await page.getAttribute(`${SIZE} [data-value="50"]`, 'aria-checked')).toBe('true');
      expect(
        (await waitForPlayback(page, (now) => now.leaderboard != null)).leaderboard!.size,
      ).toBe(50);
      await reopen(page, 60);
      const { board } = await drawn(page, 51);
      expect(board.liveRank).toBeNull();
      // The play's row is last and has no rank; the rows are the first 50 of the API, best first.
      expect(board.rows.at(-1)).toMatchObject({ live: true, rank: null });
      expect(board.rows[0]!.username).toBe('Fake Rival 001');
      expect(board.rows[49]!.username).toBe('Fake Rival 050');
      expect(board.rows.map((row) => row.rank).slice(0, 50)).toEqual(
        Array.from({ length: 50 }, (_, index) => index + 1),
      );
    });

    it('lists 100 again, with the place back', async () => {
      await openInspector(page);
      await chooseSize(page, 100);
      await reopen(page, 60);
      expect((await drawn(page, 101)).board.liveRank).toBe(51);
    });

    it('has no rank at the start of the play, below every score, in both sizes', async () => {
      await reopen(page, 0);
      const first = await drawn(page, 101);
      // The play has no pp yet: below the lowest of the 100 scores (1 pp).
      expect(first.pp).toBe(0);
      expect(first.board.liveRank).toBeNull();
      await openInspector(page);
      await chooseSize(page, 50);
      await reopen(page, 0);
      expect((await drawn(page, 51)).board.liveRank).toBeNull();
    });
  });

  describe('a board with fewer scores than its size', () => {
    let launched: LaunchedApp;
    let page: Page;

    beforeAll(async () => {
      launched = await launchApp();
      page = launched.page;
      await page.setViewportSize({ width: 1600, height: 900 });
      // Thirty scores: fewer than both sizes.
      await fakeOnlineAnswers(launched, { players: FULL_BOARD.slice(0, 30) });
      await importAndPlay(launched);
    }, 180_000);

    afterAll(async () => {
      await launched?.close();
    });

    it('ranks the play after the last score, in both sizes', async () => {
      await playUntil(page, 0);
      for (const size of [100, 50] as const) {
        if (size === 50) {
          await openInspector(page);
          await chooseSize(page, 50);
          await reopen(page, 0);
        }
        const { board } = await drawn(page, 31);
        expect(board.liveRank, `size ${size}`).toBe(31);
        expect(board.rows.at(-1), `size ${size}`).toMatchObject({ live: true, rank: 31 });
      }
    });
  });

  // ---- the pictures ------------------------------------------------------------------------------

  /**
   * The style drawn: one of the sets, Arc. What the size changes is what the board lists, which is
   * the same for every style (the first part of this file reads it from the values the playback
   * draws); Classic is drawn as a leaderboard by the checks of the look and of the follow.
   */
  const STYLES = ['arc'] as const;
  type StyleName = (typeof STYLES)[number];

  /** Where the leaderboard of each style is put in the frame, and how large. */
  const BOXES: Record<StyleName, { x: number; y: number; width: number; height: number }> = {
    arc: { x: 0, y: 374, width: 304, height: 400 },
  };

  /** A hundred made-up players, best first: from 1500 pp down by 10 pp a place. */
  const HUNDRED = Array.from(
    { length: 100 },
    (_, index) => [`Fake Rival ${String(index + 1).padStart(3, '0')}`, 1500 - index * 10] as const,
  );

  /** The moments looked at, ms after the play starts (see the follow end-to-end test for the play's pace). */
  const MOMENTS = { unknown: 4000, middle: 21_000, top: 36_300 };

  describe.each([
    { name: 'a full board', players: HUNDRED },
    { name: 'a board of thirty', players: HUNDRED.slice(0, 30) },
  ])('the pictures of $name', ({ players }) => {
    const short = players.length < 50;
    let launched: LaunchedApp;
    let page: Page;
    let box = BOXES.arc;

    beforeAll(async () => {
      ({ launched, page } = await launchWithLongMap(async (app) => {
        await fakeOnlineAnswers(app, { players });
      }));
      await openStudioWith(
        page,
        true,
        () => undefined,
        (project) => setBoard(project, 'arc', '100'),
      );
      await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
    }, 300_000);

    afterAll(async () => {
      await launched?.close();
    });

    function setBoard(project: SavedProjectData, style: StyleName, size: string): void {
      const styleId = `builtin:leaderboard.${style}`;
      const spec = BUILTIN_STYLES.get(styleId)!;
      box = BOXES[style];
      for (const clip of elementClipsOf(project.timeline) as ElementClip[]) {
        if (clip.type !== 'leaderboard') {
          clip.disabled = true;
          continue;
        }
        clip.styleId = styleId;
        clip.disabled = false;
        clip.options = {
          ...defaultOptions(spec.options),
          order: 'pp',
          boardSize: size,
        } as never;
        clip.transform.rect = { ...box };
      }
    }

    /** The picture of the board's box at `after` ms into the play, written as `name`. */
    async function picture(
      style: StyleName,
      size: string,
      after: number,
      label: string,
    ): Promise<string> {
      await openStudioWith(
        page,
        false,
        () => undefined,
        (project) => setBoard(project, style, size),
      );
      await waitForPreview(page, (now) => now.ready && now.exact, 120_000);
      const at = onFrameGrid(playStart((await savedProject(page)).project.timeline) + after);
      const pixels = await previewPixels(page, at);
      const crop = Buffer.alloc(box.width * box.height * 4);
      for (let y = 0; y < box.height; y++) {
        const start = ((box.y + y) * 1920 + box.x) * 4;
        pixels.copy(crop, y * box.width * 4, start, start + box.width * 4);
      }
      const png = makePng(box.width, box.height, (x, y) => {
        const i = (y * box.width + x) * 4;
        return [crop[i]!, crop[i + 1]!, crop[i + 2]!, crop[i + 3]!];
      });
      for (const folder of [screenshotDir, process.env.ORD_E2E_SHOTS_DIR]) {
        if (!folder) continue;
        await mkdir(folder, { recursive: true });
        await writeFile(
          path.join(folder, `board-size-${label}-${style}-n${size}-${after}.png`),
          png,
        );
      }
      return createHash('sha1').update(crop).digest('hex');
    }

    it.each(STYLES)(
      'draws %s in both sizes',
      async (style) => {
        const label = short ? 'short' : 'full';
        const moments = short ? [MOMENTS.unknown] : [MOMENTS.unknown, MOMENTS.middle, MOMENTS.top];
        for (const after of moments) {
          const hundred = await picture(style, '100', after, label);
          const fifty = await picture(style, '50', after, label);
          if (short) {
            // A board with fewer scores than either size lists them all: the size changes nothing.
            expect(fifty, `${after} ms`).toBe(hundred);
          } else if (after !== MOMENTS.top) {
            // Below the first 50 the play has no place in size 50 and has one in size 100; and the
            // rows the two sizes list differ.
            expect(fifty, `${after} ms`).not.toBe(hundred);
          }
        }
      },
      900_000,
    );
  });
});
