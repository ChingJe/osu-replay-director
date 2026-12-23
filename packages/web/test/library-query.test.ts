import { describe, expect, it } from 'vitest';
import type { BeatmapSetInfo, ReplayInfo } from '@ord/core';
import { EMPTY_FILTER } from '../src/library/filter.ts';
import type { LibraryFilter, RangeFilter, RangeKey } from '../src/library/filter.ts';
import { buildIndex } from '../src/library/library-index.ts';
import {
  BEATMAP_SORT_KEYS,
  DEFAULT_BEATMAP_SORT,
  DEFAULT_REPLAY_SORT,
  REPLAY_SORT_KEYS,
  queryBeatmaps,
  queryReplays,
} from '../src/library/query.ts';
import type { BeatmapSort, ReplaySort } from '../src/library/query.ts';
import { filterFromSearch, parseSearch } from '../src/library/search-syntax.ts';
import { beatmapSet, md5, replay } from './library-fixtures.ts';

const NOW = Date.UTC(2026, 9, 22);
const DAY = 86_400_000;

function filterWith(
  fields: Partial<Omit<LibraryFilter, 'ranges'>> = {},
  ranges: Partial<Record<RangeKey, RangeFilter>> = {},
): LibraryFilter {
  return { ...EMPTY_FILTER, ...fields, ranges: { ...EMPTY_FILTER.ranges, ...ranges } };
}

/** The filter the search box gives for `input`. */
const search = (input: string, base: LibraryFilter = EMPTY_FILTER): LibraryFilter =>
  filterFromSearch(base, parseSearch(input));

const SETS: BeatmapSetInfo[] = [
  beatmapSet({ id: 'imported:a', title: 'Blue Zenith', artist: 'xi', dateAdded: NOW - 3 * DAY }, [
    { version: 'Easy', creator: 'Mapper', starRating: 2, ar: 5, lengthMs: 89_600, bpm: 200 },
    { version: 'Hard', creator: 'Mapper', starRating: 5.995, ar: 9.25, lengthMs: 90_400 },
    {
      version: 'FOUR DIMENSIONS',
      creator: 'Quillon',
      starRating: 7.19,
      ar: 9.6,
      lengthMs: 300_000,
      bpm: 200,
    },
  ]),
  beatmapSet(
    { id: 'stable:b', title: 'Ascension', artist: 'xi', alsoIn: ['lazer:b'], dateAdded: null },
    [
      { version: 'Normal B', starRating: 5.994, ar: 9.34, bpm: null },
      { version: 'Extra B', starRating: null, ar: 9.5 },
    ],
  ),
  beatmapSet({ id: 'lazer:c', title: 'Song 10', artist: 'Camellia', dateAdded: NOW - 7 * DAY }, [
    { version: 'Insane C', starRating: 4, ar: 8 },
  ]),
  beatmapSet({ id: 'imported:d', title: 'song 2', artist: 'Camellia', dateAdded: NOW - 8 * DAY }, [
    { version: 'Light Insane D', starRating: 3, ar: 7 },
  ]),
];

const REPLAYS: ReplayInfo[] = [
  replay({
    id: 'lazer:r1',
    beatmapMd5: md5('Insane C'),
    playerName: 'Ann',
    client: 'lazer',
    mods: [{ acronym: 'HD' }, { acronym: 'DT' }],
    timestamp: NOW - 1 * DAY,
    rank: 'SH',
    starRating: 6.2,
    pp: 300,
    score: 900,
    maxCombo: 400,
  }),
  replay({
    id: 'stable:r2',
    beatmapMd5: md5('Hard'),
    playerName: 'Bob',
    mods: [{ acronym: 'CL' }],
    timestamp: NOW - 2 * DAY,
    starRating: 5.995,
    pp: 150,
    score: 500,
    maxCombo: 300,
    fileName: 'Bob - Blue Zenith.osr',
  }),
  replay({
    id: 'imported:r3',
    alsoIn: ['lazer:r3'],
    beatmapMd5: md5('missing'),
    playerName: 'Ann',
    mods: [{ acronym: 'CL' }, { acronym: 'NC' }, { acronym: 'HD' }],
    timestamp: NOW - 40 * DAY,
    fileName: 'lost map.osr',
    score: 700,
    maxCombo: 100,
  }),
  replay({
    id: 'stable:r4',
    beatmapMd5: md5('FOUR DIMENSIONS'),
    playerName: null,
    mods: [{ acronym: 'CL' }, { acronym: 'HR' }],
    timestamp: NOW - 2 * DAY,
    counts: { n300: 500, n100: 0, n50: 0, geki: 0, katu: 0, miss: 0 },
    starRating: null,
    score: 50,
    maxCombo: 1500,
  }),
];

const index = buildIndex(SETS, REPLAYS);

/** The listed sets' ids and their matching difficulties' names. */
function listed(filter: LibraryFilter, sort: BeatmapSort = DEFAULT_BEATMAP_SORT) {
  return queryBeatmaps(index, filter, sort, NOW).sets.map(({ set, matches }) => [
    set.id,
    matches.map((difficulty) => difficulty.info.version),
  ]);
}

const setIds = (filter: LibraryFilter, sort: BeatmapSort = DEFAULT_BEATMAP_SORT) =>
  queryBeatmaps(index, filter, sort, NOW).sets.map(({ set }) => set.id);

const replayIds = (filter: LibraryFilter, sort: ReplaySort = DEFAULT_REPLAY_SORT) =>
  queryReplays(index, filter, sort, NOW).replays.map((r) => r.id);

describe('the beatmaps tab', () => {
  it('lists every set and difficulty without a filter', () => {
    const results = queryBeatmaps(index, EMPTY_FILTER, DEFAULT_BEATMAP_SORT, NOW);
    expect(results.filtered).toBe(false);
    expect(results.matchedDifficulties).toBe(7);
    expect(results.sets.map(({ set }) => set.id)).toEqual([
      'stable:b',
      'imported:a',
      'imported:d',
      'lazer:c',
    ]);
    for (const { set, matches } of results.sets) expect(matches).toEqual(set.difficulties);
  });

  it('counts a word of the set for every difficulty, one of a difficulty for it only', () => {
    expect(listed(search('zenith'))).toEqual([['imported:a', ['Easy', 'Hard', 'FOUR DIMENSIONS']]]);
    expect(listed(search('quillon'))).toEqual([['imported:a', ['FOUR DIMENSIONS']]]);
    expect(listed(search('BLUE dimensions'))).toEqual([['imported:a', ['FOUR DIMENSIONS']]]);
    expect(listed(search('mapper insane'))).toEqual([
      ['imported:d', ['Light Insane D']],
      ['lazer:c', ['Insane C']],
    ]);
    expect(listed(search('zenith camellia'))).toEqual([]);
  });

  it('finds sets by source name, replay player and difficulty MD5', () => {
    expect(setIds(search('lazer'))).toEqual(['stable:b', 'lazer:c']);
    expect(listed(search('ann'))).toEqual([['lazer:c', ['Insane C']]]);
    expect(setIds(search('bob'))).toEqual(['imported:a']);
    expect(listed(search(md5('Hard').slice(4, 20)))).toEqual([['imported:a', ['Hard']]]);
  });

  it('matches text case-insensitively after composing accents', () => {
    const accented = buildIndex([beatmapSet({ title: 'CAFÉ'.normalize('NFD') })], []);
    const query = (text: string) =>
      queryBeatmaps(accented, filterWith({ text }), DEFAULT_BEATMAP_SORT, NOW).sets.length;
    expect(query('café')).toBe(1);
    expect(query('CAFÉ'.normalize('NFD'))).toBe(1);
    expect(query('cafe')).toBe(0);
  });

  it('compares ranges after rounding to the shown decimals', () => {
    expect(listed(search('ar=9.3'))).toEqual([
      ['stable:b', ['Normal B']],
      ['imported:a', ['Hard']],
    ]);
    expect(listed(search('length=90'))).toEqual([['imported:a', ['Easy', 'Hard']]]);
    expect(listed(search('length=1:30'))).toEqual([['imported:a', ['Easy', 'Hard']]]);
    // 5.995 shows as 6.00; 5.994 as 5.99.
    expect(listed(search('stars>=6'))).toEqual([['imported:a', ['Hard', 'FOUR DIMENSIONS']]]);
    expect(listed(search('stars<6 stars>5'))).toEqual([['stable:b', ['Normal B']]]);
  });

  it('honours exclusive and inclusive bounds', () => {
    expect(listed(search('ar>9.6'))).toEqual([]);
    expect(listed(search('ar>=9.6'))).toEqual([['imported:a', ['FOUR DIMENSIONS']]]);
    expect(listed(search('ar<5'))).toEqual([]);
    expect(listed(search('ar<=5'))).toEqual([['imported:a', ['Easy']]]);
  });

  it('never matches an unknown value against a bounded range', () => {
    expect(listed(search('bpm>0'))).toEqual([
      ['stable:b', ['Extra B']],
      ['imported:a', ['Easy', 'Hard', 'FOUR DIMENSIONS']],
      ['imported:d', ['Light Insane D']],
      ['lazer:c', ['Insane C']],
    ]);
    expect(listed(search('stars>=0 ar>9.4'))).toEqual([['imported:a', ['FOUR DIMENSIONS']]]);
    expect(listed(search('ar>9.4'))).toEqual([
      ['stable:b', ['Extra B']],
      ['imported:a', ['FOUR DIMENSIONS']],
    ]);
  });

  it('matches nothing when the lower bound is above the upper one', () => {
    const results = queryBeatmaps(index, search('stars>7 stars<5'), DEFAULT_BEATMAP_SORT, NOW);
    expect(results).toEqual({ sets: [], matchedDifficulties: 0, filtered: true });
  });

  it('matches the difficulty name as a whole, folded', () => {
    expect(listed(filterWith({ difficultyName: 'four dim' }))).toEqual([
      ['imported:a', ['FOUR DIMENSIONS']],
    ]);
    expect(listed(filterWith({ difficultyName: 'four sions' }))).toEqual([]);
    expect(listed(search('d="light insane"'))).toEqual([['imported:d', ['Light Insane D']]]);
    // The mapper is not part of the name.
    expect(listed(filterWith({ difficultyName: 'quillon' }))).toEqual([]);
  });

  it('filters sets by any of their sources', () => {
    expect(setIds(filterWith({ sources: ['lazer'] }))).toEqual(['stable:b', 'lazer:c']);
    expect(setIds(filterWith({ sources: ['stable', 'imported'] }))).toEqual([
      'stable:b',
      'imported:a',
      'imported:d',
    ]);
  });

  it('filters by date added, unknown dates only under all', () => {
    expect(setIds(filterWith({ date: 'd7' }))).toEqual(['imported:a', 'lazer:c']);
    expect(setIds(filterWith({ date: 'd30' }))).toEqual(['imported:a', 'imported:d', 'lazer:c']);
    expect(setIds(filterWith({ date: 'd90' }))).toHaveLength(3);
  });

  it('can list only sets with replays', () => {
    expect(setIds(filterWith({ onlyWithReplays: true }))).toEqual(['imported:a', 'lazer:c']);
  });

  it('ignores the conditions of the replays tab', () => {
    const results = queryBeatmaps(
      index,
      filterWith({ client: 'lazer', mods: ['HD'], player: 'Nobody' }),
      DEFAULT_BEATMAP_SORT,
      NOW,
    );
    expect(results.filtered).toBe(false);
    expect(results.sets).toHaveLength(4);
  });

  it('counts the matching difficulties and reports a filter', () => {
    const results = queryBeatmaps(index, search('ar>9'), DEFAULT_BEATMAP_SORT, NOW);
    expect(results.matchedDifficulties).toBe(4);
    expect(results.filtered).toBe(true);
    expect(queryBeatmaps(index, search('  '), DEFAULT_BEATMAP_SORT, NOW).filtered).toBe(false);
    expect(queryBeatmaps(index, search('x'), DEFAULT_BEATMAP_SORT, NOW).filtered).toBe(true);
    const bySource = queryBeatmaps(
      index,
      filterWith({ sources: ['stable'] }),
      DEFAULT_BEATMAP_SORT,
      NOW,
    );
    expect(bySource.filtered).toBe(true);
  });
});

describe('sorting the beatmaps tab', () => {
  const sorted = (key: BeatmapSort['key'], direction: BeatmapSort['direction'] = 'asc') =>
    setIds(EMPTY_FILTER, { key, direction });

  it('sorts titles naturally, ignoring case', () => {
    expect(sorted('title')).toEqual(['stable:b', 'imported:a', 'imported:d', 'lazer:c']);
    expect(sorted('title', 'desc')).toEqual(['lazer:c', 'imported:d', 'imported:a', 'stable:b']);
  });

  it('breaks ties by title, artist and id in their own direction', () => {
    expect(sorted('artist')).toEqual(['imported:d', 'lazer:c', 'stable:b', 'imported:a']);
    expect(sorted('artist', 'desc')).toEqual(['stable:b', 'imported:a', 'imported:d', 'lazer:c']);
    const twins = buildIndex(
      [
        beatmapSet({ id: 'lazer:2', title: 'Same', artist: 'B' }),
        beatmapSet({ id: 'stable:1', title: 'same', artist: 'b' }),
        beatmapSet({ id: 'imported:3', title: 'Same', artist: 'A' }),
      ],
      [],
    );
    for (const direction of ['asc', 'desc'] as const) {
      const ids = queryBeatmaps(twins, EMPTY_FILTER, { key: 'replays', direction }, NOW).sets.map(
        ({ set }) => set.id,
      );
      expect(ids).toEqual(['imported:3', 'lazer:2', 'stable:1']);
    }
  });

  it('sorts by the highest star rating among the matching difficulties', () => {
    expect(sorted('stars')).toEqual(['imported:d', 'lazer:c', 'stable:b', 'imported:a']);
    expect(sorted('stars', 'desc')).toEqual(['imported:a', 'stable:b', 'lazer:c', 'imported:d']);
    // Hard (5.995) and FOUR DIMENSIONS (7.19) do not match: Easy (2) is the highest left.
    expect(setIds(search('ar<9.3'), { key: 'stars', direction: 'desc' })).toEqual([
      'lazer:c',
      'imported:d',
      'imported:a',
    ]);
  });

  it('puts unknown values last in either direction', () => {
    const withUnknown = buildIndex(
      [beatmapSet({ id: 'x:1', title: 'A' }, [{ starRating: null }]), ...SETS],
      [],
    );
    for (const direction of ['asc', 'desc'] as const) {
      const ids = queryBeatmaps(withUnknown, EMPTY_FILTER, { key: 'stars', direction }, NOW).sets;
      expect(ids.at(-1)!.set.id, direction).toBe('x:1');
    }
    expect(sorted('added')).toEqual(['imported:d', 'lazer:c', 'imported:a', 'stable:b']);
    expect(sorted('added', 'desc')).toEqual(['imported:a', 'lazer:c', 'imported:d', 'stable:b']);
    expect(sorted('played', 'desc')).toEqual(['lazer:c', 'imported:a', 'stable:b', 'imported:d']);
    expect(sorted('played')).toEqual(['imported:a', 'lazer:c', 'stable:b', 'imported:d']);
  });

  it('sorts by replay count', () => {
    expect(sorted('replays', 'desc')).toEqual(['imported:a', 'lazer:c', 'stable:b', 'imported:d']);
  });

  it('accepts every sort key', () => {
    for (const key of BEATMAP_SORT_KEYS) expect(sorted(key)).toHaveLength(4);
  });
});

describe('the replays tab', () => {
  it('lists every replay newest first without a filter', () => {
    const results = queryReplays(index, EMPTY_FILTER, DEFAULT_REPLAY_SORT, NOW);
    expect(results.filtered).toBe(false);
    expect(results.replays.map((r) => r.id)).toEqual([
      'lazer:r1',
      'stable:r2',
      'stable:r4',
      'imported:r3',
    ]);
  });

  it('filters by source, client and date played', () => {
    expect(replayIds(filterWith({ sources: ['lazer'] }))).toEqual(['lazer:r1', 'imported:r3']);
    expect(replayIds(filterWith({ client: 'lazer' }))).toEqual(['lazer:r1']);
    expect(replayIds(filterWith({ client: 'stable' }))).toEqual([
      'stable:r2',
      'stable:r4',
      'imported:r3',
    ]);
    expect(replayIds(filterWith({ date: 'd30' }))).toEqual(['lazer:r1', 'stable:r2', 'stable:r4']);
    expect(replayIds(filterWith({ date: 'd90' }))).toHaveLength(4);
  });

  it('requires every selected mod, exactly, never counting CL', () => {
    expect(replayIds(filterWith({ mods: ['HD'] }))).toEqual(['lazer:r1', 'imported:r3']);
    expect(replayIds(filterWith({ mods: ['HD', 'DT'] }))).toEqual(['lazer:r1']);
    expect(replayIds(filterWith({ mods: ['NC'] }))).toEqual(['imported:r3']);
    expect(replayIds(filterWith({ mods: ['HR', 'HD'] }))).toEqual([]);
  });

  it('takes NM as no mod but CL, ignoring the other selected mods', () => {
    expect(replayIds(filterWith({ mods: ['NM'] }))).toEqual(['stable:r2']);
    expect(replayIds(filterWith({ mods: ['HD', 'NM'] }))).toEqual(['stable:r2']);
  });

  it('filters by the exact player name', () => {
    expect(replayIds(filterWith({ player: 'Ann' }))).toEqual(['lazer:r1', 'imported:r3']);
    expect(replayIds(filterWith({ player: ' Ann ' }))).toEqual(['lazer:r1', 'imported:r3']);
    expect(replayIds(filterWith({ player: 'ann' }))).toEqual([]);
  });

  it('uses the replay star rating and the difficulty other values', () => {
    expect(replayIds(search('stars>=6'))).toEqual(['lazer:r1', 'stable:r2']);
    expect(replayIds(search('stars>6'))).toEqual(['lazer:r1']);
    expect(replayIds(search('stars>=7'))).toEqual([]);
    expect(replayIds(search('ar>9'))).toEqual(['stable:r2', 'stable:r4']);
    expect(replayIds(search('d=insane'))).toEqual(['lazer:r1']);
  });

  it('never matches a range or name for a replay of an unknown beatmap', () => {
    expect(replayIds(search('ar>=0'))).not.toContain('imported:r3');
    expect(replayIds(search('stars<100 bpm>0'))).not.toContain('imported:r3');
    expect(replayIds(filterWith({ difficultyName: 'a' }))).not.toContain('imported:r3');
  });

  it('searches the replay, its difficulty and its set', () => {
    expect(replayIds(search('lost'))).toEqual(['imported:r3']);
    expect(replayIds(search('ANN'))).toEqual(['lazer:r1', 'imported:r3']);
    expect(replayIds(search(md5('missing')))).toEqual(['imported:r3']);
    expect(replayIds(search('zenith'))).toEqual(['stable:r2', 'stable:r4']);
    expect(replayIds(search('zenith quillon'))).toEqual(['stable:r4']);
    // Only the replay's own player: not those of other replays of the same set.
    expect(replayIds(search('zenith bob'))).toEqual(['stable:r2']);
    expect(replayIds(search('bob'))).toEqual(['stable:r2']);
    expect(replayIds(search('lost zenith'))).toEqual([]);
  });

  it('reports a filter of its own conditions only', () => {
    const filtered = (filter: LibraryFilter) =>
      queryReplays(index, filter, DEFAULT_REPLAY_SORT, NOW).filtered;
    expect(filtered(filterWith({ onlyWithReplays: true }))).toBe(false);
    expect(filtered(filterWith({ player: 'Ann' }))).toBe(true);
    expect(filtered(filterWith({ text: 'x' }))).toBe(true);
  });
});

describe('sorting the replays tab', () => {
  const sorted = (key: ReplaySort['key'], direction: ReplaySort['direction'] = 'asc') =>
    replayIds(EMPTY_FILTER, { key, direction });

  it('sorts grades best first when descending', () => {
    const grades = queryReplays(
      index,
      EMPTY_FILTER,
      { key: 'grade', direction: 'desc' },
      NOW,
    ).replays.map((r) => r.grade);
    expect(grades).toEqual(['X', 'SH', 'SH', 'S']);
    expect(sorted('grade')).toEqual(['stable:r2', 'lazer:r1', 'imported:r3', 'stable:r4']);
  });

  it('puts unknown players, beatmaps, star ratings and pp last', () => {
    expect(sorted('player')).toEqual(['lazer:r1', 'imported:r3', 'stable:r2', 'stable:r4']);
    expect(sorted('player', 'desc')).toEqual(['stable:r2', 'lazer:r1', 'imported:r3', 'stable:r4']);
    expect(sorted('beatmap')).toEqual(['stable:r4', 'stable:r2', 'lazer:r1', 'imported:r3']);
    expect(sorted('beatmap', 'desc')).toEqual([
      'lazer:r1',
      'stable:r2',
      'stable:r4',
      'imported:r3',
    ]);
    expect(sorted('stars')).toEqual(['stable:r2', 'lazer:r1', 'stable:r4', 'imported:r3']);
    expect(sorted('pp', 'desc')).toEqual(['lazer:r1', 'stable:r2', 'stable:r4', 'imported:r3']);
  });

  it('sorts mods by their shown acronyms, no mods first', () => {
    expect(sorted('mods')).toEqual(['stable:r2', 'lazer:r1', 'imported:r3', 'stable:r4']);
    expect(sorted('mods', 'desc')).toEqual(['stable:r4', 'imported:r3', 'lazer:r1', 'stable:r2']);
  });

  it('sorts mods by the acronyms in the order they are written', () => {
    const plays = [
      ['x:hdfl', ['HD', 'FL']],
      ['x:hddthr', ['HR', 'DT', 'HD']],
      ['x:hdhr', ['HD', 'HR']],
    ] as const;
    const order = queryReplays(
      buildIndex(
        SETS,
        plays.map(([id, mods]) =>
          replay({ id, mods: mods.map((acronym) => ({ acronym })), timestamp: NOW - DAY }),
        ),
      ),
      EMPTY_FILTER,
      { key: 'mods', direction: 'asc' },
      NOW,
    ).replays.map((r) => r.id);
    expect(order).toEqual(['x:hddthr', 'x:hdfl', 'x:hdhr']);
  });

  it("gives the beatmap's length at the replay's speed, and sorts by it", () => {
    const lengths = Object.fromEntries(
      queryReplays(index, EMPTY_FILTER, DEFAULT_REPLAY_SORT, NOW).replays.map((r) => [
        r.id,
        r.lengthMs,
      ]),
    );
    // DT plays 120 s in 80 s; an unknown beatmap has no length.
    expect(lengths).toEqual({
      'lazer:r1': 80_000,
      'stable:r2': 90_400,
      'imported:r3': null,
      'stable:r4': 300_000,
    });
    expect(sorted('length')).toEqual(['lazer:r1', 'stable:r2', 'stable:r4', 'imported:r3']);
    expect(sorted('length', 'desc')).toEqual(['stable:r4', 'stable:r2', 'lazer:r1', 'imported:r3']);
    // A custom speed counts: lazer's DT at 1.25×.
    const custom = buildIndex(SETS, [
      replay({
        id: 'lazer:r5',
        beatmapMd5: md5('Insane C'),
        mods: [{ acronym: 'DT', settings: { speed_change: 1.25 } }],
      }),
    ]);
    const [only] = queryReplays(custom, EMPTY_FILTER, DEFAULT_REPLAY_SORT, NOW).replays;
    expect(only!.lengthMs).toBe(96_000);
  });

  it('sorts by the numbers of the play', () => {
    expect(sorted('combo', 'desc')).toEqual(['stable:r4', 'lazer:r1', 'stable:r2', 'imported:r3']);
    expect(sorted('score')).toEqual(['stable:r4', 'stable:r2', 'imported:r3', 'lazer:r1']);
    expect(sorted('date')).toEqual(['imported:r3', 'stable:r2', 'stable:r4', 'lazer:r1']);
    expect(sorted('accuracy', 'desc')[0]).toBe('stable:r4');
  });

  it('breaks ties by date, newest first, then id', () => {
    // Every replay has no misses: the date decides, then the id for the two of the same day.
    expect(sorted('misses')).toEqual(['lazer:r1', 'stable:r2', 'stable:r4', 'imported:r3']);
    expect(sorted('misses', 'desc')).toEqual(['lazer:r1', 'stable:r2', 'stable:r4', 'imported:r3']);
  });

  it('sorts by the best-ranked source: stable, lazer, imported', () => {
    const sourced = buildIndex(
      [],
      [
        replay({ id: 'imported:1', timestamp: 4 }),
        replay({ id: 'lazer:2', timestamp: 3 }),
        replay({ id: 'imported:3', alsoIn: ['stable:3', 'lazer:3'], timestamp: 2 }),
        replay({ id: 'nowhere', timestamp: 1 }),
      ],
    );
    const ids = (direction: 'asc' | 'desc') =>
      queryReplays(sourced, EMPTY_FILTER, { key: 'source', direction }, NOW).replays.map(
        (r) => r.id,
      );
    expect(ids('asc')).toEqual(['imported:3', 'lazer:2', 'imported:1', 'nowhere']);
    expect(ids('desc')).toEqual(['imported:1', 'lazer:2', 'imported:3', 'nowhere']);
  });

  it('accepts every sort key', () => {
    for (const key of REPLAY_SORT_KEYS) expect(sorted(key)).toHaveLength(4);
  });
});
