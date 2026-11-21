import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { replayUrl } from '@ord/core';
import type { ReplayInfo } from '@ord/core';
import { LAZER_VERSION, osrFile } from '../../../test-support/osr.ts';
import { dataPaths, resolveOrdUrl } from '../src/index.ts';
import type { LibraryService } from '../src/index.ts';
import type { ImportLimits } from '../src/model/limits.ts';
import { REPLAY_INDEX_VERSION } from '../src/model/replays.ts';
import {
  importBytes,
  listTree,
  makeTempRoot,
  openTestLibrary,
  outcome,
  removeTempRoot,
} from './helpers.ts';
import type { TestLibrary } from './helpers.ts';

let tempRoot: string;
let dataDir: string;
let current: TestLibrary;

async function open(limits: Partial<ImportLimits> = {}): Promise<LibraryService> {
  current = await openTestLibrary(dataDir, { limits });
  return current.library;
}

const MD5_A = 'a'.repeat(32);
const MD5_B = '0123456789abcdef'.repeat(2);

function stableReplay(overrides: Parameters<typeof osrFile>[0] = {}): Uint8Array {
  return osrFile({
    beatmapMd5: MD5_A,
    playerName: 'Someone',
    counts: { n300: 10, n100: 2, n50: 1, geki: 3, katu: 1, miss: 4 },
    score: 123_456,
    maxCombo: 42,
    modsBits: 8 | 64, // HD, DT
    timestamp: Date.UTC(2024, 4, 6, 7, 8, 9),
    frames: [
      { time: 0, x: 10, y: 20, buttons: 0 },
      { time: 16, x: 11, y: 21, buttons: 5 },
    ],
    ...overrides,
  });
}

function sha(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex').slice(0, 32);
}

const replaysDir = (): string => path.join(dataDir, 'replays');
const indexFile = (): string => path.join(replaysDir(), 'index.json');

beforeEach(async () => {
  tempRoot = await makeTempRoot();
  dataDir = path.join(tempRoot, 'data');
});

afterEach(async () => {
  await removeTempRoot(tempRoot);
});

describe('importing replays', () => {
  it('stores the file under the id of its contents and lists its header', async () => {
    const library = await open();
    const bytes = stableReplay();
    const result = await importBytes(library, tempRoot, 'Someone - Song [Hard].osr', bytes);
    const id = sha(bytes);
    expect(outcome(result)).toEqual({ ok: true, type: 'replay', id: `imported:${id}` });
    expect(new Uint8Array(await readFile(path.join(replaysDir(), `${id}.osr`)))).toEqual(bytes);

    const expected: ReplayInfo = {
      id: `imported:${id}`,
      fileName: 'Someone - Song [Hard].osr',
      beatmapMd5: MD5_A,
      playerName: 'Someone',
      client: 'stable',
      version: 20_260_412,
      mods: [{ acronym: 'HD' }, { acronym: 'DT' }, { acronym: 'CL' }],
      timestamp: Date.UTC(2024, 4, 6, 7, 8, 9),
      counts: { n300: 10, n100: 2, n50: 1, geki: 3, katu: 1, miss: 4 },
      score: 123_456,
      maxCombo: 42,
      perfect: false,
    };
    expect(await library.listReplays()).toEqual([expected]);
    // The listing survives a restart, read from the index.
    expect(await (await open()).listReplays()).toEqual([expected]);
    expect(current.logs).toEqual([]);
  });

  it('keeps one copy of a replay imported twice, under any file name', async () => {
    const library = await open();
    const bytes = stableReplay();
    const first = await importBytes(library, tempRoot, 'a.osr', bytes);
    const second = await importBytes(library, tempRoot, 'b.OSR', bytes);
    expect(outcome(second)).toEqual(outcome(first));
    // The second time the replay was already in the library.
    expect(first.ok && first.change).toBe('added');
    expect(second.ok && second.change).toBe('unchanged');
    const listed = await library.listReplays();
    expect(listed.map((replay) => replay.fileName)).toEqual(['b.OSR']);
    expect((await readdir(replaysDir())).sort()).toEqual([`${sha(bytes)}.osr`, 'index.json']);
    expect(await readdir(path.join(dataDir, '.ord-import-tmp'))).toEqual([]);
  });

  it('lists newest first and filters by beatmap MD5', async () => {
    const library = await open();
    const old = stableReplay({ timestamp: Date.UTC(2020, 0, 1) });
    const recent = stableReplay({ timestamp: Date.UTC(2025, 0, 1), beatmapMd5: MD5_B });
    const middle = stableReplay({ timestamp: Date.UTC(2022, 0, 1) });
    for (const [name, bytes] of [
      ['old.osr', old],
      ['recent.osr', recent],
      ['middle.osr', middle],
    ] as const) {
      await importBytes(library, tempRoot, name, bytes);
    }
    expect((await library.listReplays()).map((replay) => replay.fileName)).toEqual([
      'recent.osr',
      'middle.osr',
      'old.osr',
    ]);
    expect((await library.listReplays(MD5_A)).map((replay) => replay.fileName)).toEqual([
      'middle.osr',
      'old.osr',
    ]);
    expect((await library.listReplays(MD5_B.toUpperCase())).map((r) => r.fileName)).toEqual([
      'recent.osr',
    ]);
    expect(await library.listReplays('f'.repeat(32))).toEqual([]);
  });

  it('reads a lazer replay with its own mods and settings', async () => {
    const library = await open();
    const bytes = osrFile({
      version: LAZER_VERSION,
      beatmapMd5: MD5_B,
      modsBits: 64,
      lazer: {
        onlineId: null,
        mods: [{ acronym: 'DT', settings: { speed_change: 1.3 } }],
        statistics: { great: 5 },
        maximumStatistics: { great: 5 },
        clientVersion: '',
        rank: null,
        userId: null,
        totalScoreWithoutMods: null,
        pauses: [],
      },
    });
    await importBytes(library, tempRoot, 'lazer.osr', bytes);
    const [replay] = await library.listReplays();
    expect(replay).toMatchObject({
      client: 'lazer',
      version: LAZER_VERSION,
      mods: [{ acronym: 'DT', settings: { speed_change: 1.3 } }],
    });
    expect((await (await open()).listReplays())[0]).toEqual(replay);
  });

  it('keeps the grade lazer gave and computes lazer’s accuracy from the statistics', async () => {
    const library = await open();
    const lazerReplay = (
      fileName: string,
      score: number,
      rank: string | null,
      maximumStatistics: Record<string, number>,
    ) =>
      importBytes(
        library,
        tempRoot,
        fileName,
        osrFile({
          version: LAZER_VERSION,
          beatmapMd5: MD5_B,
          score,
          lazer: {
            onlineId: null,
            mods: [],
            statistics: {
              great: 3,
              ok: 1,
              miss: 1,
              large_tick_hit: 4,
              large_tick_miss: 1,
              slider_tail_hit: 2,
              small_bonus: 5,
            },
            maximumStatistics,
            clientVersion: '',
            rank,
            userId: null,
            totalScoreWithoutMods: null,
            pauses: [],
          },
        }),
      );
    const maximum = { great: 5, large_tick_hit: 5, slider_tail_hit: 2, small_bonus: 10 };
    await lazerReplay('graded.osr', 1, 'SH', maximum);
    // Older lazer versions store no maximum statistics: no accuracy.
    await lazerReplay('old.osr', 2, 'B', {});
    await lazerReplay('odd.osr', 3, 'Q', maximum);
    await importBytes(library, tempRoot, 'stable.osr', stableReplay({ beatmapMd5: MD5_B }));
    const byName = async (target: LibraryService) =>
      Object.fromEntries(
        (await target.listReplays()).map((replay) => [
          replay.fileName,
          { rank: replay.rank, accuracy: replay.accuracy },
        ]),
      );
    // Bonuses do not count; misses count for nothing (lazer's ComputeAccuracy).
    const accuracy = (3 * 300 + 100 + 4 * 30 + 2 * 150) / (5 * 300 + 5 * 30 + 2 * 150);
    const expected = {
      'graded.osr': { rank: 'SH', accuracy },
      'old.osr': { rank: 'B', accuracy: undefined },
      'odd.osr': { rank: undefined, accuracy },
      'stable.osr': { rank: undefined, accuracy: undefined },
    };
    expect(await byName(library)).toEqual(expected);
    // Kept in the index.
    expect(await byName(await open())).toEqual(expected);
  });

  it('marks a lazer play that failed and went on, and keeps the mark in the index', async () => {
    const library = await open();
    const lazerReplay = (fileName: string, rank: string, statistics: Record<string, number>) =>
      importBytes(
        library,
        tempRoot,
        fileName,
        osrFile({
          version: LAZER_VERSION,
          beatmapMd5: MD5_B,
          score: fileName.length,
          lazer: {
            onlineId: null,
            mods: [],
            statistics,
            maximumStatistics: { great: 10 },
            clientVersion: '',
            rank,
            userId: null,
            totalScoreWithoutMods: null,
            pauses: [],
          },
        }),
      );
    // Rank F with a result for every one of the ten objects, against one that stopped at seven.
    await lazerReplay('went-on.osr', 'F', { great: 6, ok: 2, miss: 2 });
    await lazerReplay('stopped.osr', 'F', { great: 5, ok: 1, miss: 1 });
    await lazerReplay('passed.osr', 'S', { great: 10 });
    const marks = async (target: LibraryService) =>
      Object.fromEntries(
        (await target.listReplays()).map((replay) => [replay.fileName, replay.continuedAfterFail]),
      );
    const expected = { 'went-on.osr': true, 'stopped.osr': undefined, 'passed.osr': undefined };
    expect(await marks(library)).toEqual(expected);
    expect(await marks(await open())).toEqual(expected);
  });

  it('keeps a beatmap MD5 that cannot match any difficulty as null', async () => {
    const library = await open();
    await importBytes(library, tempRoot, 'x.osr', stableReplay({ beatmapMd5: 'not an md5' }));
    await importBytes(library, tempRoot, 'y.osr', stableReplay({ beatmapMd5: null }));
    expect((await library.listReplays()).map((replay) => replay.beatmapMd5)).toEqual([null, null]);
  });

  it.each([
    ['garbage', new TextEncoder().encode('this is not a replay at all')],
    ['an empty file', new Uint8Array(0)],
    ['a truncated replay', stableReplay().subarray(0, 60)],
    ['a taiko replay', stableReplay({ mode: 1 })],
    ['corrupt frames', stableReplay({ rawFrames: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]) })],
  ])('rejects %s as INVALID_REPLAY and stores nothing', async (_name, bytes) => {
    const library = await open();
    const result = await importBytes(library, tempRoot, 'bad.osr', bytes);
    expect(outcome(result)).toEqual({ ok: false, code: 'INVALID_REPLAY' });
    expect(result.ok ? '' : result.error.message).not.toContain(tempRoot);
    expect(await readdir(replaysDir())).toEqual([]);
    expect(await readdir(path.join(dataDir, '.ord-import-tmp'))).toEqual([]);
    expect(await library.listReplays()).toEqual([]);
  });

  it('refuses a replay larger than the limit before parsing it', async () => {
    const bytes = stableReplay();
    const library = await open({ maxReplayBytes: bytes.length - 1 });
    const result = await importBytes(library, tempRoot, 'big.osr', bytes);
    expect(outcome(result)).toEqual({ ok: false, code: 'FILE_TOO_LARGE' });
    expect(await readdir(replaysDir())).toEqual([]);
    const fits = await open({ maxReplayBytes: bytes.length });
    expect(outcome(await importBytes(fits, tempRoot, 'big.osr', bytes))).toMatchObject({
      ok: true,
    });
  });

  it('leaves the imported file unchanged', async () => {
    const library = await open();
    const bytes = stableReplay();
    const source = path.join(tempRoot, 'source.osr');
    await writeFile(source, bytes);
    await library.importPaths([source]);
    expect(new Uint8Array(await readFile(source))).toEqual(bytes);
  });
});

describe('the replay index', () => {
  async function importTwo(): Promise<{ ids: string[]; listed: ReplayInfo[] }> {
    const library = await open();
    const first = stableReplay({ timestamp: Date.UTC(2021, 0, 1) });
    const second = stableReplay({ timestamp: Date.UTC(2023, 0, 1), beatmapMd5: MD5_B });
    await importBytes(library, tempRoot, 'first.osr', first);
    await importBytes(library, tempRoot, 'second.osr', second);
    return { ids: [sha(first), sha(second)], listed: await library.listReplays() };
  }

  it('is rebuilt from the files when it is missing', async () => {
    const { listed } = await importTwo();
    await rm(indexFile());
    const library = await open();
    // The original file names are not in the files; the stored ones stand in.
    expect(await library.listReplays()).toEqual(
      listed.map((replay) => ({ ...replay, fileName: `${replay.id.slice(9)}.osr` })),
    );
    expect(existsSync(indexFile())).toBe(true);
    expect(current.logs).toEqual([]);
  });

  it.each([
    ['not JSON', '{ nope'],
    ['of another version', JSON.stringify({ indexVersion: REPLAY_INDEX_VERSION + 1, replays: [] })],
    ['malformed', JSON.stringify({ indexVersion: REPLAY_INDEX_VERSION, replays: [{ id: 1 }] })],
    [
      'with a bad entry',
      JSON.stringify({
        indexVersion: REPLAY_INDEX_VERSION,
        replays: [{ id: 'a'.repeat(32), fileName: 'x', client: 'other' }],
      }),
    ],
  ])('is rebuilt when it is %s', async (_name, content) => {
    const { listed } = await importTwo();
    await writeFile(indexFile(), content);
    const library = await open();
    expect((await library.listReplays()).map((replay) => replay.id)).toEqual(
      listed.map((replay) => replay.id),
    );
    const saved = JSON.parse(await readFile(indexFile(), 'utf-8'));
    expect(saved.indexVersion).toBe(REPLAY_INDEX_VERSION);
    expect(saved.replays).toHaveLength(2);
  });

  /** The saved index with every entry's score replaced, so a rebuild shows. */
  async function indexWithScore(
    score: number,
  ): Promise<{ indexVersion: number; replays: object[] }> {
    const saved = JSON.parse(await readFile(indexFile(), 'utf-8'));
    saved.replays = saved.replays.map((entry: object) => ({ ...entry, score }));
    return saved;
  }

  it('is rebuilt from the files when it is of another version, keeping the file names', async () => {
    const { listed } = await importTwo();
    const old = await indexWithScore(999);
    await writeFile(
      indexFile(),
      JSON.stringify({ ...old, indexVersion: REPLAY_INDEX_VERSION + 1 }),
    );
    const library = await open();
    expect(await library.listReplays()).toEqual(listed);
    const saved = JSON.parse(await readFile(indexFile(), 'utf-8'));
    expect(saved.indexVersion).toBe(REPLAY_INDEX_VERSION);
    expect(saved.replays.map((entry: { score: number }) => entry.score)).toEqual([
      123_456, 123_456,
    ]);
  });

  it('is rebuilt from the files as a whole when one entry is malformed', async () => {
    const { listed } = await importTwo();
    const index = await indexWithScore(999);
    index.replays.push({ id: 'c'.repeat(32), fileName: 'gone.osr' });
    await writeFile(indexFile(), JSON.stringify(index));
    const library = await open();
    expect(await library.listReplays()).toEqual(listed);
    const saved = JSON.parse(await readFile(indexFile(), 'utf-8'));
    expect(saved.replays).toHaveLength(2);
  });

  it('is written again when a file is gone even if nothing is new', async () => {
    const { ids, listed } = await importTwo();
    await rm(path.join(replaysDir(), `${ids[1]}.osr`));
    const library = await open();
    expect(await library.listReplays()).toEqual([listed[1]]);
    const saved = JSON.parse(await readFile(indexFile(), 'utf-8'));
    expect(saved.replays.map((entry: { id: string }) => entry.id)).toEqual([ids[0]]);
  });

  it('leaves out (and logs) a stored file larger than the replay limit when rebuilt', async () => {
    const { ids } = await importTwo();
    await rm(indexFile());
    const sizes = await Promise.all(
      ids.map(async (id) => (await readFile(path.join(replaysDir(), `${id}.osr`))).length),
    );
    const library = await open({ maxReplayBytes: Math.min(...sizes) - 1 });
    expect(await library.listReplays()).toEqual([]);
    expect(current.logs.map((log) => log.message).sort()).toEqual(
      ids.map((id) => `Replay "${id}.osr" could not be read and was left out.`).sort(),
    );
  });

  it('drops entries whose file is gone and adds files it does not know', async () => {
    const { ids, listed } = await importTwo();
    await rm(path.join(replaysDir(), `${ids[0]}.osr`));
    const extra = stableReplay({ score: 1 });
    await writeFile(path.join(replaysDir(), `${sha(extra)}.osr`), extra);
    const library = await open();
    const now = await library.listReplays();
    expect(now.map((replay) => replay.id).sort()).toEqual(
      [`imported:${ids[1]}`, `imported:${sha(extra)}`].sort(),
    );
    expect(now.find((replay) => replay.id === listed[0]!.id)?.fileName).toBe('second.osr');
    const saved = JSON.parse(await readFile(indexFile(), 'utf-8'));
    expect(saved.replays).toHaveLength(2);
  });

  it('leaves out (and logs) a stored file that cannot be parsed, and ignores other files', async () => {
    await importTwo();
    await rm(indexFile());
    const broken = `${'b'.repeat(32)}.osr`;
    await writeFile(path.join(replaysDir(), broken), 'broken');
    await writeFile(path.join(replaysDir(), 'notes.txt'), 'not a replay');
    await writeFile(path.join(replaysDir(), 'Upper.osr'), stableReplay());
    const library = await open();
    expect(await library.listReplays()).toHaveLength(2);
    expect(current.logs.map((log) => log.message)).toEqual([
      `Replay "${broken}" could not be read and was left out.`,
    ]);
    // Nothing was deleted.
    expect(await readdir(replaysDir())).toContain(broken);
  });

  it('is not written for an empty folder', async () => {
    await open();
    expect(await listTree(dataDir)).toEqual(['.ord-import-tmp', 'replays', 'skins', 'songs']);
  });
});

describe('serving replays', () => {
  it('serves the stored file at its ord:// URL and nothing else in the folder', async () => {
    const library = await open();
    const bytes = stableReplay();
    await importBytes(library, tempRoot, 'r.osr', bytes);
    const [replay] = await library.listReplays();
    const paths = dataPaths(dataDir);
    const roots = {
      songs: paths.songs,
      skins: paths.skins,
      replays: paths.replays,
      assets: path.join(tempRoot, 'assets'),
      pictures: path.join(tempRoot, 'pictures'),
      builtinSkins: path.join(tempRoot, 'none'),
      app: null,
      local: null,
    };
    const url = replayUrl(replay!.id);
    expect(url).toBe(`ord://imported/replays/${sha(bytes)}.osr`);
    const resolved = await resolveOrdUrl(url, roots);
    expect(resolved).toEqual({
      ok: true,
      filePath: expect.stringMatching(new RegExp(`${sha(bytes)}\\.osr$`)),
    });
    for (const other of [
      'ord://imported/replays/index.json',
      'ord://imported/replays/',
      `ord://imported/replays/${sha(bytes)}.osr/x`,
      `ord://imported/replays/x/${sha(bytes)}.osr`,
      'ord://imported/replays/..%2Fsongs%2Fx.osr',
      `ord://builtin/replays/${sha(bytes)}.osr`,
      `ord://imported/replays/${'c'.repeat(32)}.osr`,
    ]) {
      expect((await resolveOrdUrl(other, roots)).ok, other).toBe(false);
    }
  });
});
