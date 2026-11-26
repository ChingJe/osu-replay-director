// Times the library model on made-up data the size of a large local library (about 3,000 sets,
// 16,000 difficulties and 1,500 replays). Each key stroke in the search box parses the box and
// queries again; the target for that is 50 ms. The limits asserted here are looser, so that a
// slow or busy machine does not fail the suite; the measured times are always printed, with the
// ones over the target marked.
import { describe, expect, it } from 'vitest';
import type { BeatmapSetInfo, DifficultyInfo, ReplayInfo } from '@ord/core';
import { EMPTY_FILTER } from '../src/library/filter.ts';
import { buildIndex } from '../src/library/library-index.ts';
import { DEFAULT_REPLAY_SORT, queryBeatmaps, queryReplays } from '../src/library/query.ts';
import type { BeatmapSort } from '../src/library/query.ts';
import { filterFromSearch, parseSearch } from '../src/library/search-syntax.ts';
import { difficulty, md5, replay } from './library-fixtures.ts';
import { lcg } from '../../../test-support/random.ts';

const NOW = Date.UTC(2026, 9, 22);
const SET_COUNT = 3000;
const REPLAY_COUNT = 1500;
const WORDS = ['blue', 'zenith', 'camellia', 'freedom', 'dive', 'night', 'sky', 'dream', 'ghost'];
const VERSIONS = ['Easy', 'Normal', 'Hard', 'Insane', 'Extra', 'Expert'];
const SOURCES = ['stable', 'lazer', 'imported'] as const;

function library(): { sets: BeatmapSetInfo[]; replays: ReplayInfo[] } {
  const next = lcg(42);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!;
  const sets: BeatmapSetInfo[] = [];
  const md5s: string[] = [];
  for (let i = 0; i < SET_COUNT; i++) {
    const title = `${pick(WORDS)} ${pick(WORDS)} ${i}`;
    const artist = `${pick(WORDS)} artist ${i % 400}`;
    const difficulties: DifficultyInfo[] = [];
    // 5 or 6 difficulties: 16,000 in all.
    const count = i < 1000 ? 6 : 5;
    for (let j = 0; j < count; j++) {
      const hash = md5(`${i}/${j}`);
      md5s.push(hash);
      difficulties.push(
        difficulty({
          version: `${pick(VERSIONS)} ${j}`,
          creator: `mapper ${i % 700}`,
          title,
          artist,
          md5: hash,
          starRating: next() < 0.05 ? null : 1 + next() * 8,
          ar: Math.round(next() * 100) / 10,
          cs: Math.round(20 + next() * 50) / 10,
          od: Math.round(next() * 100) / 10,
          hp: Math.round(next() * 100) / 10,
          lengthMs: 30_000 + next() * 400_000,
          bpm: next() < 0.02 ? null : 80 + next() * 220,
          objectCount: 100 + Math.floor(next() * 1500),
        }),
      );
    }
    sets.push({
      id: `${pick(SOURCES)}:${i}`,
      title,
      artist,
      creator: `mapper ${i % 700}`,
      difficulties,
      ...(next() < 0.2 ? { alsoIn: [`lazer:${i}`] } : {}),
      dateAdded: NOW - Math.floor(next() * 1000) * 86_400_000,
    });
  }
  const replays: ReplayInfo[] = [];
  for (let i = 0; i < REPLAY_COUNT; i++) {
    replays.push(
      replay({
        id: `${pick(SOURCES)}:r${i}`,
        beatmapMd5: next() < 0.05 ? md5(`missing ${i}`) : pick(md5s),
        playerName: `player ${i % 25}`,
        client: next() < 0.5 ? 'stable' : 'lazer',
        mods: next() < 0.5 ? [{ acronym: 'CL' }] : [{ acronym: 'HD' }, { acronym: 'DT' }],
        timestamp: NOW - Math.floor(next() * 400) * 86_400_000,
        score: Math.floor(next() * 10_000_000),
        starRating: next() < 0.1 ? null : 1 + next() * 9,
        pp: next() < 0.1 ? null : next() * 500,
      }),
    );
  }
  return { sets, replays };
}

/** The median of `runs` timings of `work`, in ms. */
function median(runs: number, work: () => void): number {
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const start = performance.now();
    work();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  return times[Math.floor(runs / 2)]!;
}

/** The target for a key stroke (parse the box and query again), in ms. */
const TARGET_MS = 50;
/**
 * The limit asserted for a query, much looser than the target: a shared CI runner with two slow
 * cores is several times slower than a development machine. It still catches a query that has
 * become quadratic.
 */
const QUERY_LIMIT_MS = 1000;
/** The limit asserted for building the index, loose for the same reason. */
const BUILD_LIMIT_MS = 4000;

/** `ms` for the report, marked when it is over the target. */
const timing = (ms: number): string =>
  `${Math.round(ms * 10) / 10} ms${ms > TARGET_MS ? ` (over the ${TARGET_MS} ms target)` : ''}`;

/** The test process's stdout (the web package's tests are typed without Node's types). */
const stdout = (globalThis as { process?: { stdout?: { write(text: string): unknown } } }).process
  ?.stdout;

/**
 * Prints the report. Written to stdout directly rather than with `console.log`, which some
 * reporters (vitest's minimal one) hide for passing tests.
 */
function report(lines: readonly string[]): void {
  const text = lines.join('\n');
  if (stdout) stdout.write(`${text}\n`);
  else console.log(text);
}

describe('library model performance', () => {
  const { sets, replays } = library();

  it('builds the index and answers a key stroke quickly', () => {
    expect(sets.reduce((sum, set) => sum + set.difficulties.length, 0)).toBe(16_000);
    // Warm up, then time.
    buildIndex(sets, replays);
    const buildMs = median(5, () => buildIndex(sets, replays));
    const index = buildIndex(sets, replays);

    const sort: BeatmapSort = { key: 'stars', direction: 'desc' };
    const strokes = [
      // Found only in difficulty names: every difficulty is checked.
      'insane',
      'e',
      'b',
      'bl',
      'blue',
      'blue ar>9',
      'blue ar>9 stars>=5.5',
      'blue ar>9 stars>=5.5 length<3:00',
      'blue ar>9 stars>=5.5 length<3:00 diff=insane',
    ];
    // Most sets pass the set-level conditions, so every key stroke looks at most difficulties.
    const base = { ...EMPTY_FILTER, sources: ['stable', 'lazer'] as const };
    const typeOne = (input: string) =>
      queryBeatmaps(index, filterFromSearch(base, parseSearch(input)), sort, NOW);
    for (const input of strokes) typeOne(input);
    const strokeMs = strokes.map((input) => median(5, () => typeOne(input)));
    const noFilterMs = median(5, () =>
      queryBeatmaps(index, EMPTY_FILTER, { key: 'title', direction: 'asc' }, NOW),
    );
    const replaysMs = median(5, () =>
      queryReplays(
        index,
        filterFromSearch({ ...EMPTY_FILTER, mods: ['HD'] }, parseSearch('player stars>4')),
        DEFAULT_REPLAY_SORT,
        NOW,
      ),
    );

    report([
      `Library model timings (median of 5; target ${TARGET_MS} ms per query, asserted limit ${QUERY_LIMIT_MS} ms):`,
      `  buildIndex: ${Math.round(buildMs)} ms`,
      `  queryBeatmaps, no filter, title sort: ${timing(noFilterMs)}`,
      ...strokes.map((input, i) => `  key stroke "${input}": ${timing(strokeMs[i]!)}`),
      `  queryReplays with conditions: ${timing(replaysMs)}`,
    ]);
    expect(typeOne(strokes.at(-1)!).sets.length).toBeGreaterThan(0);
    expect(Math.max(...strokeMs, noFilterMs, replaysMs)).toBeLessThan(QUERY_LIMIT_MS);
    expect(buildMs).toBeLessThan(BUILD_LIMIT_MS);
  });
});
