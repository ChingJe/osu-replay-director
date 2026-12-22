import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  AppliedMod,
  BeatmapSetInfo,
  DifficultyInfo,
  LibraryKind,
  PerformanceProgress,
  ReplayInfo,
} from '@ord/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LAZER_VERSION, osrFile } from '../../../test-support/osr.ts';
import { until } from '../../../test-support/timing.ts';
import { HelperError } from '../src/helper/client.ts';
import type { PpScore } from '../src/helper/protocol.ts';
import { PerformanceService } from '../src/performance/service.ts';
import type { PerformanceHelper, PerformanceOptions } from '../src/performance/service.ts';
import { makeTempRoot, removeTempRoot } from './helpers.ts';

let root: string;
let services: PerformanceService[];

beforeEach(async () => {
  root = await makeTempRoot();
  services = [];
});

afterEach(async () => {
  await Promise.all(services.map((service) => service.close()));
  await removeTempRoot(root);
});

const md5 = (n: number): string => n.toString(16).padStart(32, '0');

function difficulty(n: number, objectCount = 10): DifficultyInfo {
  return {
    filename: `${n}.osu`,
    version: `Diff ${n}`,
    title: 'Song',
    artist: 'Artist',
    creator: 'Mapper',
    cs: 4,
    ar: 9,
    od: 8,
    hp: 5,
    lengthMs: 60_000,
    objectCount,
    audio: null,
    previewTime: -1,
    background: null,
    md5: md5(n),
    starRating: null,
    bpm: null,
  };
}

function set(id: string, difficulties: DifficultyInfo[], alsoIn?: string[]): BeatmapSetInfo {
  return {
    id,
    title: 'Song',
    artist: 'Artist',
    creator: 'Mapper',
    difficulties,
    dateAdded: null,
    ...(alsoIn && { alsoIn }),
  };
}

function replay(
  id: string,
  beatmap: number | null,
  overrides: Partial<ReplayInfo> = {},
): ReplayInfo {
  return {
    id,
    fileName: `${id}.osr`,
    beatmapMd5: beatmap === null ? null : md5(beatmap),
    playerName: 'player',
    client: 'stable',
    version: 20260101,
    mods: [{ acronym: 'HD' }, { acronym: 'CL' }],
    timestamp: 0,
    counts: { n300: 8, n100: 1, n50: 0, geki: 0, katu: 0, miss: 1 },
    score: 123_456,
    maxCombo: 7,
    perfect: false,
    ...overrides,
  };
}

/** A helper that computes made-up values: the star rating is the beatmap's number. */
class FakeHelper implements PerformanceHelper {
  version = '2026.1.0';
  calls: {
    method: string;
    params: unknown;
    objectCount?: number | undefined;
    background?: boolean | undefined;
  }[] = [];
  failWith: HelperError | null = null;
  /** Files (by name) answered with this error code. */
  errors = new Map<string, string>();
  /** Files (by name) that make every request naming them fail as a whole, with this code. */
  breaks = new Map<string, 'TIMEOUT' | 'EXITED'>();

  #number(file: string): number {
    return Number(path.basename(file, '.osu'));
  }

  #break(files: string[]): void {
    for (const file of files) {
      const code = this.breaks.get(path.basename(file));
      if (code) throw new HelperError(code, `no answer for ${path.basename(file)}`);
    }
  }

  #item<T>(file: string, value: () => T) {
    const code = this.errors.get(path.basename(file));
    return code
      ? { ok: false as const, error: { code: code as 'INTERNAL', message: code } }
      : { ok: true as const, ...value() };
  }

  async ppInfo(options?: { background?: boolean }) {
    this.calls.push({ method: 'pp.info', params: {}, background: options?.background });
    if (this.failWith) throw this.failWith;
    return { calculatorVersion: this.version };
  }

  ppStars: PerformanceHelper['ppStars'] = async (params, options) => {
    this.calls.push({ method: 'pp.stars', params, background: options?.background });
    if (this.failWith) throw this.failWith;
    this.#break(params.beatmaps.map((beatmap) => beatmap.path));
    params.beatmaps.forEach((_, index) => {
      options?.onProgress?.({
        requestId: 1,
        done: index + 1,
        total: params.beatmaps.length,
        phase: 'stars',
      });
    });
    return {
      calculatorVersion: this.version,
      results: params.beatmaps.map((beatmap) =>
        this.#item(beatmap.path, () => ({ starRating: this.#number(beatmap.path), maxCombo: 100 })),
      ),
    };
  };

  ppScores: PerformanceHelper['ppScores'] = async (params, options) => {
    this.calls.push({ method: 'pp.scores', params, background: options?.background });
    if (this.failWith) throw this.failWith;
    this.#break(params.scores.map((score) => score.path));
    return {
      calculatorVersion: this.version,
      results: params.scores.map((score) =>
        this.#item(score.path, () => ({
          starRating: this.#number(score.path) + 0.5,
          pp: 100 + score.statistics.great,
        })),
      ),
    };
  };

  ppDifficulty: PerformanceHelper['ppDifficulty'] = async (params, options) => {
    this.calls.push({ method: 'pp.difficulty', params, objectCount: options?.objectCount });
    if (this.failWith) throw this.failWith;
    return {
      starRating: 1,
      // Tells the answers apart: the number of the question.
      maxCombo: this.calls.length,
      ssPp: 1,
      timedStars: [],
      strains: { sectionMs: 400, startTime: 0, skills: {} },
      calculatorVersion: this.version,
    };
  };

  ppPlay: PerformanceHelper['ppPlay'] = async (params, options) => {
    this.calls.push({ method: 'pp.play', params, objectCount: options?.objectCount });
    if (this.failWith) throw this.failWith;
    return { points: [], finalPp: 0, fcPp: 0, ssPp: 1, calculatorVersion: this.version };
  };

  methods(): string[] {
    return this.calls.map((call) => call.method);
  }

  /** The beatmap files of every batch asked for, by name. */
  batches(): string[][] {
    return this.calls.flatMap(({ method, params }) => {
      if (method !== 'pp.stars' && method !== 'pp.scores') return [];
      const items = Object.values(params as Record<string, { path: string }[]>)[0]!;
      return [items.map((item) => path.basename(item.path))];
    });
  }
}

interface Harness {
  service: PerformanceService;
  helper: FakeHelper;
  progress: PerformanceProgress[];
  changes: LibraryKind[][];
  logs: string[];
  clock: { now: number };
  lists: { sets: BeatmapSetInfo[]; replays: ReplayInfo[] };
}

/**
 * A service over made-up lists. `ord://<source>/songs/<set>/<n>.osu` resolves to `<root>/<n>.osu`
 * for every set in `files` (all sets by default); replays resolve to `<root>/<id>.osr`.
 */
function harness(
  lists: { sets: BeatmapSetInfo[]; replays: ReplayInfo[] },
  options: Partial<PerformanceOptions> & { helper?: FakeHelper; files?: string[] } = {},
): Harness {
  const helper = options.helper ?? new FakeHelper();
  const progress: PerformanceProgress[] = [];
  const changes: LibraryKind[][] = [];
  const logs: string[] = [];
  const clock = { now: 0 };
  const service = new PerformanceService({
    helper,
    cacheFile: path.join(root, 'cache', 'performance.json'),
    resolveFile: async (url) => {
      const match = /^ord:\/\/\w+\/(songs|replays)\/([^/]+)(?:\/(.+))?$/.exec(url);
      if (!match) return null;
      const [, kind, id, file] = match;
      if (kind === 'replays') return path.join(root, decodeURIComponent(id!));
      const setId = `${url.split('/')[2]}:${decodeURIComponent(id!)}`;
      if (options.files && !options.files.includes(setId)) return null;
      return path.join(root, decodeURIComponent(file!));
    },
    onProgress: (update) => progress.push(update),
    onChange: (kinds) => changes.push(kinds),
    log: (message) => logs.push(message),
    now: () => clock.now,
    ...options,
  });
  services.push(service);
  service.attach({
    listBeatmapSets: async () => lists.sets,
    listReplays: async () => lists.replays,
  });
  return { service, helper, progress, changes, logs, clock, lists };
}

async function run(h: Harness): Promise<void> {
  h.service.update();
  await h.service.idle();
}

/** The star ratings of the first set, as the library lists them. */
async function starsOf(h: Harness): Promise<(number | null)[]> {
  const [first] = await h.service.annotateBeatmapSets(h.lists.sets);
  return first!.difficulties.map((entry) => entry.starRating);
}

describe('PerformanceService', () => {
  it('computes every difficulty, then every replay, and adds the values to the lists', async () => {
    const lists = {
      sets: [set('stable:a', [difficulty(3), difficulty(5)]), set('imported:b', [difficulty(7)])],
      replays: [replay('stable:r1', 5), replay('imported:r2', 9), replay('stable:r3', null)],
    };
    const h = harness(lists);
    expect(
      (await h.service.annotateBeatmapSets(lists.sets))[0]!.difficulties[0]!.starRating,
    ).toBeNull();
    await run(h);
    expect(h.helper.methods()).toEqual(['pp.info', 'pp.stars', 'pp.scores']);
    const sets = await h.service.annotateBeatmapSets(lists.sets);
    expect(sets.flatMap((s) => s.difficulties.map((d) => d.starRating))).toEqual([3, 5, 7]);
    const replays = await h.service.annotateReplays(lists.replays);
    // r2's beatmap is not in the library and r3 has none: nothing is computed for them.
    expect(replays.map((r) => [r.starRating, r.pp])).toEqual([
      [5.5, 108],
      [null, null],
      [null, null],
    ]);
    // The inputs are left unchanged.
    expect(lists.sets[0]!.difficulties[0]!.starRating).toBeNull();
  });

  it('sends a stable replay as its header and total score, without ScoreV2', async () => {
    const lists = {
      sets: [set('stable:a', [difficulty(4)])],
      replays: [
        replay('stable:r1', 4),
        replay('stable:r2', 4, { mods: [{ acronym: 'CL' }, { acronym: 'SV2' }] }),
      ],
    };
    const h = harness(lists);
    await run(h);
    const scores = (
      h.helper.calls.find((call) => call.method === 'pp.scores')!.params as { scores: PpScore[] }
    ).scores;
    expect(scores[0]).toEqual({
      path: path.join(root, '4.osu'),
      mods: [{ acronym: 'HD' }, { acronym: 'CL' }],
      maxCombo: 7,
      statistics: {
        great: 8,
        ok: 1,
        meh: 0,
        miss: 1,
        largeTickHit: 0,
        largeTickMiss: 0,
        smallTickHit: 0,
        smallTickMiss: 0,
        sliderTailHit: 0,
      },
      legacyTotalScore: 123_456,
    });
    expect(scores[1]).not.toHaveProperty('legacyTotalScore');
  });

  it("reads a lazer replay's statistics from its file", async () => {
    const statistics = {
      great: 30,
      ok: 2,
      miss: 1,
      large_tick_hit: 12,
      large_tick_miss: 1,
      slider_tail_hit: 9,
    };
    const mods: AppliedMod[] = [{ acronym: 'DT', settings: { speed_change: 1.3 } }];
    await writeFile(
      path.join(root, 'r1.osr'),
      osrFile({
        version: LAZER_VERSION,
        lazer: {
          onlineId: null,
          mods,
          statistics,
          maximumStatistics: {},
          clientVersion: '',
          rank: 'A',
          userId: null,
          totalScoreWithoutMods: null,
          pauses: [],
        },
      }),
    );
    // A lazer replay file without score data can never be computed; one that is missing, later.
    await writeFile(path.join(root, 'r2.osr'), osrFile({ version: LAZER_VERSION }));
    const lazer = { client: 'lazer' as const, mods, rank: 'A' as const };
    const lists = {
      sets: [set('lazer:a', [difficulty(6, 33)])],
      replays: [
        replay('lazer:r1', 6, lazer),
        replay('lazer:r2', 6, lazer),
        replay('lazer:r3', 6, lazer),
      ],
    };
    const h = harness(lists);
    await run(h);
    const scores = (
      h.helper.calls.find((call) => call.method === 'pp.scores')!.params as { scores: PpScore[] }
    ).scores;
    expect(scores).toEqual([
      {
        path: path.join(root, '6.osu'),
        mods,
        maxCombo: 7,
        statistics: {
          great: 30,
          ok: 2,
          meh: 0,
          miss: 1,
          largeTickHit: 12,
          largeTickMiss: 1,
          smallTickHit: 0,
          smallTickMiss: 0,
          sliderTailHit: 9,
        },
      },
    ]);
    expect((await h.service.annotateReplays(lists.replays)).map((r) => r.pp)).toEqual([
      130,
      null,
      null,
    ]);
    h.helper.calls = [];
    await run(h);
    // Only the missing file is tried again.
    expect(h.helper.methods()).toEqual(['pp.info']);
  });

  it("passes a lazer replay's maximum statistics on when its file has them", async () => {
    const mods: AppliedMod[] = [{ acronym: 'SV2' }];
    await writeFile(
      path.join(root, 'r1.osr'),
      osrFile({
        version: LAZER_VERSION,
        lazer: {
          onlineId: null,
          mods,
          statistics: { great: 32, miss: 1, large_tick_hit: 12, ignore_hit: 9 },
          // ScoreV2 does not judge slider tails: they are stored as ignore_hit.
          maximumStatistics: { great: 33, large_tick_hit: 12, ignore_hit: 9 },
          clientVersion: '',
          rank: 'A',
          userId: null,
          totalScoreWithoutMods: null,
          pauses: [],
        },
      }),
    );
    const lists = {
      sets: [set('lazer:a', [difficulty(6, 33)])],
      replays: [replay('lazer:r1', 6, { client: 'lazer' as const, mods, rank: 'A' as const })],
    };
    const h = harness(lists);
    await run(h);
    const scores = (
      h.helper.calls.find((call) => call.method === 'pp.scores')!.params as { scores: PpScore[] }
    ).scores;
    expect(scores[0]!.maximumStatistics).toEqual({
      great: 33,
      ok: 0,
      meh: 0,
      miss: 0,
      largeTickHit: 12,
      largeTickMiss: 0,
      smallTickHit: 0,
      smallTickMiss: 0,
      sliderTailHit: 0,
    });
  });

  it('gives unfinished plays a star rating but no pp', async () => {
    const lists = {
      sets: [set('stable:a', [difficulty(2, 10)]), set('lazer:b', [difficulty(3, 10)])],
      replays: [
        // 9 judgements of 10 objects: the play ended early.
        replay('stable:r1', 2, { counts: { n300: 8, n100: 0, n50: 0, geki: 0, katu: 0, miss: 1 } }),
        replay('stable:r2', 2),
        // lazer's grade decides when there is one.
        replay('stable:r3', 3, { rank: 'F' }),
        replay('stable:r4', 3, {
          rank: 'B',
          counts: { n300: 1, n100: 0, n50: 0, geki: 0, katu: 0, miss: 0 },
        }),
      ],
    };
    const h = harness(lists);
    await run(h);
    const replays = await h.service.annotateReplays(lists.replays);
    expect(replays.map((r) => [r.starRating, r.pp])).toEqual([
      [2.5, null],
      [2.5, 108],
      [3.5, null],
      [3.5, 101],
    ]);
  });

  it('keeps the values in the cache folder, under the calculator version', async () => {
    const lists = { sets: [set('stable:a', [difficulty(3)])], replays: [replay('stable:r1', 3)] };
    const first = harness(lists);
    await run(first);
    await first.service.close();
    const saved = JSON.parse(await readFile(path.join(root, 'cache', 'performance.json'), 'utf8'));
    expect(saved).toMatchObject({
      format: 1,
      calculatorVersion: '2026.1.0',
      stars: { [md5(3)]: [3, 100] },
      scores: { r1: [3.5, 108] },
    });

    const second = harness(lists);
    expect((await second.service.annotateReplays(lists.replays))[0]!.pp).toBe(108);
    await run(second);
    expect(second.helper.methods()).toEqual(['pp.info']);

    // Another calculator: everything is computed again, and the lists are told at once.
    const helper = new FakeHelper();
    helper.version = '2027.1.0';
    const third = harness(lists, { helper });
    third.service.update();
    await third.service.idle();
    expect(third.helper.methods()).toEqual(['pp.info', 'pp.stars', 'pp.scores']);
    expect(third.changes[0]).toEqual(['songs', 'replays']);
  });

  it('ignores a cache file it cannot read', async () => {
    const lists = { sets: [set('stable:a', [difficulty(3)])], replays: [] };
    const h = harness(lists, { cacheFile: path.join(root, 'broken.json') });
    await writeFile(path.join(root, 'broken.json'), '{ not json');
    await run(h);
    expect((await h.service.annotateBeatmapSets(lists.sets))[0]!.difficulties[0]!.starRating).toBe(
      3,
    );
  });

  it('remembers beatmaps that cannot be computed, and tries missing files again', async () => {
    const lists = {
      sets: [set('stable:a', [difficulty(1), difficulty(2), difficulty(3)])],
      replays: [replay('stable:r1', 1)],
    };
    for (const n of [1, 2, 3]) await writeFile(path.join(root, `${n}.osu`), 'osu');
    const h = harness(lists);
    h.helper.errors.set('1.osu', 'INVALID_BEATMAP');
    h.helper.errors.set('2.osu', 'NOT_FOUND');
    await run(h);
    expect(
      (await h.service.annotateBeatmapSets(lists.sets))[0]!.difficulties.map((d) => d.starRating),
    ).toEqual([null, null, 3]);
    // No replay of an uncomputable beatmap is sent.
    expect(h.helper.methods()).toEqual(['pp.info', 'pp.stars']);
    h.helper.calls = [];
    h.helper.errors.clear();
    await run(h);
    expect(h.helper.calls[1]!.params).toEqual({
      beatmaps: [{ path: path.join(root, '2.osu'), mods: [] }],
    });

    // Files that are gone are tried again too, and logged once per run.
    const gone = harness(
      { sets: [set('stable:z', [difficulty(1), difficulty(2)])], replays: [] },
      { files: [], cacheFile: path.join(root, 'other-cache.json') },
    );
    await run(gone);
    expect(gone.logs).toEqual(['2 beatmap files were not found; tried again next time']);
    expect(gone.helper.methods()).toEqual(['pp.info']);
  });

  it('finds the file through the other sources of a merged set', async () => {
    const lists = {
      sets: [set('imported:a', [difficulty(8)], ['stable:a', 'lazer:a'])],
      replays: [],
    };
    const h = harness(lists, { files: ['lazer:a'] });
    await run(h);
    expect((await h.service.annotateBeatmapSets(lists.sets))[0]!.difficulties[0]!.starRating).toBe(
      8,
    );
  });

  it('paces the progress and change events', async () => {
    const lists = {
      sets: [
        set(
          'stable:a',
          Array.from({ length: 10 }, (_, i) => difficulty(i + 1)),
        ),
      ],
      replays: [],
    };
    const h = harness(lists, { batchSize: 2 });
    const stars = h.helper.ppStars;
    // Each batch takes 100 ms of the clock; values come in every batch.
    h.helper.ppStars = async (params, options) => {
      h.clock.now += 100;
      return stars(params, options);
    };
    await run(h);
    const times = h.progress.map((p) => p.done);
    expect(h.progress[0]).toEqual({ phase: 'difficulties', done: 0, total: 10 });
    expect(h.progress.at(-1)).toEqual({ phase: 'difficulties', done: 10, total: 10 });
    expect(times).toEqual([...times].sort((a, b) => a - b));
    // 500 ms in all: progress at most every 250 ms, plus the first and the last.
    expect(h.progress.length).toBeLessThanOrEqual(4);
    // Less than 5 s: one change, at the end of the phase.
    expect(h.changes).toEqual([['songs']]);
  });

  it('reports changes at most every 5 seconds while a phase runs', async () => {
    const lists = {
      sets: [
        set(
          'stable:a',
          Array.from({ length: 12 }, (_, i) => difficulty(i + 1)),
        ),
      ],
      replays: [],
    };
    const h = harness(lists, { batchSize: 1 });
    const stars = h.helper.ppStars;
    h.helper.ppStars = async (params, options) => {
      h.clock.now += 1_000;
      return stars(params, options);
    };
    await run(h);
    // 12 s: changes after 5 s and 10 s, and the last one at the end.
    expect(h.changes).toEqual([['songs'], ['songs'], ['songs']]);
  });

  it('stays quiet without a helper, and logs it once', async () => {
    const lists = { sets: [set('stable:a', [difficulty(1)])], replays: [] };
    const h = harness(lists);
    h.helper.failWith = new HelperError('UNAVAILABLE', 'missing');
    await run(h);
    await run(h);
    expect(h.progress).toEqual([]);
    expect(h.logs).toHaveLength(1);
    h.helper.failWith = null;
    await run(h);
    expect((await h.service.annotateBeatmapSets(lists.sets))[0]!.difficulties[0]!.starRating).toBe(
      1,
    );
  });

  it('ends a phase when the helper stops working', async () => {
    const sets = [
      set(
        'stable:a',
        [1, 2, 3, 4].map((n) => difficulty(n)),
      ),
    ];
    for (const n of [1, 2, 3, 4]) await writeFile(path.join(root, `${n}.osu`), 'osu');
    const h = harness({ sets, replays: [replay('stable:r1', 1)] }, { batchSize: 2 });
    const stars = h.helper.ppStars;
    let asked = 0;
    // From the second batch on, no computation comes back, whatever is asked for.
    h.helper.ppStars = async (params, options) => {
      if (++asked > 1) h.helper.failWith = new HelperError('EXITED', 'crashed');
      return stars(params, options);
    };
    await run(h);
    expect(h.progress.at(-1)).toEqual({ phase: 'difficulties', done: 4, total: 4 });
    expect(h.changes).toEqual([['songs']]);
    // The second batch, and the service's own test beatmap.
    expect(h.helper.batches()).toEqual([['1.osu', '2.osu'], ['3.osu', '4.osu'], ['probe.osu']]);
    expect(h.logs).toEqual(['Star ratings and pp cannot be computed now']);

    // The helper was at fault, not the beatmap: nothing is remembered about it.
    h.helper.failWith = null;
    asked = Number.NEGATIVE_INFINITY;
    await run(h);
    expect(await starsOf(h)).toEqual([1, 2, 3, 4]);
    expect((await h.service.annotateReplays(h.lists.replays))[0]!.pp).not.toBeNull();
  });

  it.each(['TIMEOUT', 'EXITED'] as const)(
    'goes past a beatmap whose star rating ends in %s, and remembers it',
    async (code) => {
      const sets = [
        set(
          'stable:a',
          [1, 2, 3, 4].map((n) => difficulty(n)),
        ),
      ];
      for (const n of [1, 2, 3, 4]) await writeFile(path.join(root, `${n}.osu`), 'osu');
      const h = harness({ sets, replays: [replay('stable:r1', 1), replay('stable:r2', 2)] });
      h.helper.breaks.set('2.osu', code);
      await run(h);
      expect(await starsOf(h)).toEqual([1, null, 3, 4]);
      const plays = await h.service.annotateReplays(h.lists.replays);
      expect(plays.map((play) => play.pp !== null)).toEqual([true, false]);
      expect(h.helper.batches()).toEqual([
        ['1.osu', '2.osu', '3.osu', '4.osu'],
        ['probe.osu'],
        ['1.osu'],
        ['2.osu'],
        ['probe.osu'],
        ['3.osu'],
        ['4.osu'],
        ['1.osu'],
      ]);
      expect(h.logs).toEqual([
        `The star rating of ${md5(2)} could not be computed: no answer for 2.osu`,
      ]);

      // The next start does not wait for it again.
      await h.service.close();
      const next = harness(h.lists);
      await run(next);
      expect(await starsOf(next)).toEqual([1, null, 3, 4]);
      expect(next.helper.methods()).toEqual(['pp.info']);
    },
  );

  it.each(['TIME_LIMIT', 'OUT_OF_MEMORY'])(
    'asks again, alone, for a beatmap the helper gave up on (%s)',
    async (code) => {
      const sets = [
        set(
          'stable:a',
          [1, 2, 3].map((n) => difficulty(n)),
        ),
      ];
      for (const n of [1, 2, 3]) await writeFile(path.join(root, `${n}.osu`), 'osu');
      const h = harness({ sets, replays: [] });
      h.helper.errors.set('1.osu', code).set('2.osu', code).set('3.osu', 'INTERNAL');
      const stars = h.helper.ppStars;
      // The first failed only because of the others.
      h.helper.ppStars = async (params, options) => {
        if (params.beatmaps.length === 1) h.helper.errors.delete('1.osu');
        return stars(params, options);
      };
      await run(h);
      expect(await starsOf(h)).toEqual([1, null, null]);
      expect(h.helper.batches()).toEqual([['1.osu', '2.osu', '3.osu'], ['1.osu'], ['2.osu']]);
      expect(h.logs).toHaveLength(2);
      // The second is remembered; one that failed for an unknown reason is tried again.
      h.helper.calls = [];
      h.helper.errors.clear();
      await run(h);
      expect(h.helper.batches()).toEqual([['3.osu']]);
      expect(await starsOf(h)).toEqual([1, null, 3]);
    },
  );

  it('keeps what a batch answered at once, and asks for the slow beatmaps last', async () => {
    const sets = [
      set(
        'stable:a',
        [1, 2, 3, 4].map((n) => difficulty(n)),
      ),
    ];
    for (const n of [1, 2, 3, 4]) await writeFile(path.join(root, `${n}.osu`), 'osu');
    let now = 0;
    const h = harness({ sets, replays: [] }, { batchSize: 2, now: () => (now += 1000) });
    h.helper.errors.set('1.osu', 'TIME_LIMIT');
    const stars = h.helper.ppStars;
    // Asked for alone, the slow one takes until the application is closed.
    h.helper.ppStars = async (params, options) => {
      const answer = stars(params, options);
      if (params.beatmaps.length > 1) return answer;
      return new Promise((_resolve, reject) => {
        options?.signal?.addEventListener('abort', () =>
          reject(new HelperError('CANCELLED', 'closed')),
        );
      });
    };
    h.service.update();
    await until(() => h.helper.batches().length === 3);
    expect(h.helper.batches()).toEqual([['1.osu', '2.osu'], ['3.osu', '4.osu'], ['1.osu']]);
    expect(await starsOf(h)).toEqual([null, 2, 3, 4]);
    // The slow one does not count as done yet.
    expect(h.progress.at(-1)).toEqual({ phase: 'difficulties', done: 3, total: 4 });

    // Closed meanwhile, the next start has the others and asks for the slow one alone.
    await h.service.close();
    const next = harness(h.lists);
    await run(next);
    expect(next.helper.batches()).toEqual([['1.osu']]);
    expect(await starsOf(next)).toEqual([1, 2, 3, 4]);
  });

  it('goes past a replay whose pp the helper cannot finish, and remembers it', async () => {
    const sets = [
      set(
        'stable:a',
        [1, 2, 3].map((n) => difficulty(n)),
      ),
    ];
    for (const n of [1, 2, 3]) await writeFile(path.join(root, `${n}.osu`), 'osu');
    const replays = [1, 2, 3].map((n) => replay(`stable:r${n}`, n));
    const h = harness({ sets, replays: [] });
    await run(h);
    h.lists.replays = replays;
    h.helper.breaks.set('1.osu', 'TIMEOUT');
    await run(h);
    const pp = async (): Promise<boolean[]> =>
      (await h.service.annotateReplays(replays)).map((play) => play.pp !== null);
    expect(await pp()).toEqual([false, true, true]);
    h.helper.calls = [];
    h.helper.breaks.clear();
    await run(h);
    expect(h.helper.batches()).toEqual([]);
    expect(await pp()).toEqual([false, true, true]);
  });

  it('runs again when the library changes during a run', async () => {
    const lists = { sets: [set('stable:a', [difficulty(1)])], replays: [] as ReplayInfo[] };
    const h = harness(lists);
    const stars = h.helper.ppStars;
    let first = true;
    // The library gains a set while the first star ratings are computed.
    h.helper.ppStars = async (params, options) => {
      if (first) {
        first = false;
        lists.sets = [...lists.sets, set('stable:b', [difficulty(2)])];
        h.service.update();
      }
      return stars(params, options);
    };
    await run(h);
    expect(h.helper.methods().filter((m) => m === 'pp.stars')).toHaveLength(2);
    expect(
      (await h.service.annotateBeatmapSets(lists.sets)).map((s) => s.difficulties[0]!.starRating),
    ).toEqual([1, 2]);
  });

  it('does not remember as unreadable a file that went away while it was read', async () => {
    const lists = {
      sets: [set('stable:a', [difficulty(1), difficulty(2)])],
      replays: [] as ReplayInfo[],
    };
    // 1.osu is gone (a library move or a delete took it while the helper read it).
    await writeFile(path.join(root, '2.osu'), 'osu');
    const h = harness(lists);
    h.helper.errors.set('1.osu', 'INVALID_BEATMAP');
    await run(h);
    h.helper.errors.clear();
    await run(h);
    expect(
      (await h.service.annotateBeatmapSets(lists.sets))[0]!.difficulties.map((d) => d.starRating),
    ).toEqual([1, 2]);
    // The same for a replay's pp: its beatmap went away while it was computed.
    lists.replays = [replay('stable:r1', 2)];
    h.helper.errors.set('2.osu', 'INVALID_BEATMAP');
    await rm(path.join(root, '2.osu'));
    h.helper.calls = [];
    await run(h);
    expect(h.helper.methods()).toEqual(['pp.info', 'pp.scores']);
    h.helper.errors.clear();
    h.helper.calls = [];
    await run(h);
    expect(h.helper.methods()).toEqual(['pp.info', 'pp.scores']);
    expect((await h.service.annotateReplays(lists.replays))[0]!.pp).not.toBeNull();
  });

  it.each([
    ['rejects', true],
    ['still answers', false],
  ])(
    'aborts the request in flight on pause, which %s, keeps nothing of it, and resumes',
    async (_, rejects) => {
      const lists = {
        sets: [set('stable:a', [difficulty(1), difficulty(2), difficulty(3)])],
        replays: [] as ReplayInfo[],
      };
      const h = harness(lists, { batchSize: 1 });
      const stars = h.helper.ppStars;
      let entered: () => void = () => {};
      const started = new Promise<void>((resolve) => {
        entered = resolve;
      });
      let first = true;
      h.helper.ppStars = async (params, options) => {
        if (first) {
          first = false;
          entered();
          // Never ends by itself: only the abort ends it, with an error or (a helper that
          // finished just then) with its answer.
          await new Promise<void>((resolve) =>
            options?.signal?.addEventListener('abort', () => resolve(), { once: true }),
          );
          if (rejects) throw options?.signal?.reason;
        }
        return stars(params, options);
      };
      h.service.update();
      await started;
      const resume = await h.service.pause();
      const starRatings = async () =>
        (await h.service.annotateBeatmapSets(lists.sets))[0]!.difficulties.map((d) => d.starRating);
      expect(await starRatings()).toEqual([null, null, null]);
      const sent = h.helper.methods().length;
      h.service.update();
      await h.service.idle();
      expect(h.helper.methods()).toHaveLength(sent);
      resume();
      resume();
      await h.service.idle();
      expect(await starRatings()).toEqual([1, 2, 3]);
      expect(h.logs).toEqual([]);
    },
  );

  describe('pp.difficulty and pp.play', () => {
    const request = { beatmap: { setId: 'stable:a', md5: md5(4) }, mods: [{ acronym: 'DT' }] };
    const lists = () => ({
      sets: [set('imported:x', [difficulty(4, 1234)], ['stable:a'])],
      replays: [],
    });

    it('find the file of a difficulty by its set and MD5', async () => {
      const h = harness(lists());
      await h.service.difficulty(request);
      await h.service.play({ ...request, snapshots: [] });
      expect(h.helper.calls.map((call) => call.params)).toEqual([
        { path: path.join(root, '4.osu'), mods: [{ acronym: 'DT' }] },
        { path: path.join(root, '4.osu'), mods: [{ acronym: 'DT' }], snapshots: [] },
      ]);
      // The helper's time limit follows the size of the beatmap.
      expect(h.helper.calls.map((call) => call.objectCount)).toEqual([1234, 1234]);
    });

    it('keep what the helper answered, and answer a repeated request from memory', async () => {
      const h = harness(lists());
      const first = await h.service.difficulty(request);
      const again = await h.service.difficulty({ ...request, mods: [{ acronym: 'DT' }] });
      expect(again).toEqual(first);
      expect(h.helper.methods()).toEqual(['pp.difficulty']);
    });

    it('fail with NOT_FOUND for a kept answer once the beatmap left the library', async () => {
      const l = lists();
      const h = harness(l);
      await h.service.difficulty(request);
      l.sets = [];
      await expect(h.service.difficulty(request)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect(h.helper.methods()).toEqual(['pp.difficulty']);
    });

    it('treat mod acronyms in any case as the same mods', async () => {
      const h = harness(lists());
      await h.service.difficulty({ ...request, mods: [{ acronym: 'dt' }] });
      await h.service.difficulty({ ...request, mods: [{ acronym: 'DT' }] });
      expect(h.helper.methods()).toEqual(['pp.difficulty']);
    });

    it('ask the helper again when any input differs', async () => {
      const h = harness({
        sets: [set('imported:x', [difficulty(4, 1234), difficulty(5, 99)], ['stable:a'])],
        replays: [],
      });
      const ask = (mods: AppliedMod[], n = 4) =>
        h.service.difficulty({ beatmap: { setId: 'stable:a', md5: md5(n) }, mods });
      await ask([{ acronym: 'DT', settings: { speed_change: 1.5, adjust_pitch: true } }]);
      const sent = () => h.helper.methods().length;
      expect(sent()).toBe(1);
      // The order of a mod's settings does not matter.
      await ask([{ acronym: 'DT', settings: { adjust_pitch: true, speed_change: 1.5 } }]);
      expect(sent()).toBe(1);
      // The others are other inputs: a setting's value, a setting, the mod, the mods' number
      // and order, no mods, the beatmap.
      const others: [AppliedMod[], number?][] = [
        [[{ acronym: 'DT', settings: { speed_change: 1.3, adjust_pitch: true } }]],
        [[{ acronym: 'DT', settings: { speed_change: 1.5 } }]],
        [[{ acronym: 'NC', settings: { speed_change: 1.5, adjust_pitch: true } }]],
        [[{ acronym: 'HD' }, { acronym: 'DT' }]],
        [[{ acronym: 'DT' }, { acronym: 'HD' }]],
        [[{ acronym: 'DT' }]],
        [[]],
        [[{ acronym: 'DT', settings: { speed_change: 1.5, adjust_pitch: true } }], 5],
      ];
      for (const [index, [mods, n]] of others.entries()) {
        await ask(mods, n);
        expect(sent(), `case ${index}`).toBe(index + 2);
      }
    });

    it('drop a kept answer once the calculator is another version', async () => {
      const h = harness(lists());
      await h.service.difficulty(request);
      h.helper.version = '2027.1.0';
      // Kept until the service learns of the new version (any answer of the helper says it).
      await h.service.difficulty(request);
      expect(h.helper.methods()).toEqual(['pp.difficulty']);
      await run(h);
      await h.service.difficulty(request);
      expect(h.helper.methods().filter((method) => method === 'pp.difficulty')).toHaveLength(2);
    });

    it('keep a bounded number of answers, the least recently used going first', async () => {
      const h = harness(
        {
          sets: [set('imported:x', [difficulty(4), difficulty(5), difficulty(6)], ['stable:a'])],
          replays: [],
        },
        { difficultyCacheEntries: 2 },
      );
      const ask = (n: number) =>
        h.service.difficulty({ beatmap: { setId: 'stable:a', md5: md5(n) }, mods: [] });
      await ask(4);
      await ask(5);
      await ask(4);
      expect(h.helper.methods()).toHaveLength(2);
      await ask(6);
      expect(h.helper.methods()).toHaveLength(3);
      // 5 was the least recently used: gone; 4 and 6 are kept.
      await ask(4);
      await ask(6);
      expect(h.helper.methods()).toHaveLength(3);
      await ask(5);
      expect(h.helper.methods()).toHaveLength(4);
    });

    it('keep nothing when the size is 0, and do not keep failures', async () => {
      const none = harness(lists(), { difficultyCacheEntries: 0 });
      await none.service.difficulty(request);
      await none.service.difficulty(request);
      expect(none.helper.methods()).toHaveLength(2);

      const h = harness(lists());
      h.helper.failWith = new HelperError('TIMEOUT', 'slow');
      await expect(h.service.difficulty(request)).rejects.toBeDefined();
      h.helper.failWith = null;
      await h.service.difficulty(request);
      await h.service.difficulty(request);
      expect(h.helper.methods()).toEqual(['pp.difficulty', 'pp.difficulty']);
    });

    it('share one answer between equal requests made at the same time', async () => {
      const h = harness(lists());
      const [a, b] = await Promise.all([
        h.service.difficulty(request),
        h.service.difficulty(request),
      ]);
      expect(a).toEqual(b);
      expect(h.helper.methods()).toEqual(['pp.difficulty']);
    });

    it('ask for the background computation as background work, and for these as the player', async () => {
      const h = harness({
        sets: [set('stable:a', [difficulty(4)])],
        replays: [replay('stable:r1', 4)],
      });
      await run(h);
      await h.service.difficulty(request);
      const asked = h.helper.calls.map((call) => [call.method, call.background ?? false]);
      expect(asked).toEqual([
        ['pp.info', true],
        ['pp.stars', true],
        ['pp.scores', true],
        ['pp.difficulty', false],
      ]);
    });

    it('fail with NOT_FOUND for a difficulty not in the library', async () => {
      const h = harness(lists());
      for (const beatmap of [
        { setId: 'stable:a', md5: md5(5) },
        { setId: 'stable:zz', md5: md5(4) },
      ]) {
        await expect(h.service.difficulty({ ...request, beatmap })).rejects.toMatchObject({
          code: 'NOT_FOUND',
        });
      }
      const missing = harness(lists(), { files: [] });
      await expect(missing.service.play({ ...request, snapshots: [] })).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    });

    it("turn the helper's errors into the page's", async () => {
      const h = harness(lists());
      const cases: [string, string][] = [
        ['UNAVAILABLE', 'HELPER_UNAVAILABLE'],
        ['EXITED', 'HELPER_UNAVAILABLE'],
        ['NOT_FOUND', 'NOT_FOUND'],
        ['BAD_REQUEST', 'BAD_REQUEST'],
        ['INVALID_BEATMAP', 'INTERNAL'],
        ['TIMEOUT', 'INTERNAL'],
      ];
      for (const [code, expected] of cases) {
        h.helper.failWith = new HelperError(code as 'INTERNAL', `/secret/path: ${code}`);
        const error = (await h.service.difficulty(request).catch((e: unknown) => e)) as Error & {
          code: string;
        };
        expect(error).toMatchObject({ name: 'OrdError', code: expected });
        expect(error.message).not.toContain('/secret/path');
      }
    });
  });
});
