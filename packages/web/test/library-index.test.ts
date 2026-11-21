import { describe, expect, it } from 'vitest';
import type { DifficultyInfo, ReplayCounts, ReplayInfo } from '@ord/core';
import { buildIndex, difficultyKey } from '../src/library/library-index.ts';
import { beatmapSet, md5, replay } from './library-fixtures.ts';

/** Header counts with `n300` 300s, `n100` 100s, `n50` 50s and `miss` misses. */
function counts(n300: number, n100 = 0, n50 = 0, miss = 0): ReplayCounts {
  return { n300, n100, n50, geki: 0, katu: 0, miss };
}

/** The index's only replay, for `overrides` on a set whose difficulty has `objectCount` 100. */
function indexedReplay(overrides: Partial<ReplayInfo>, objectCount = 100) {
  const index = buildIndex([beatmapSet({}, [{ objectCount }])], [replay(overrides)]);
  return index.replays[0]!;
}

describe('indexing sets', () => {
  it('lists the sources of a set: its own, then those it is also in', () => {
    const index = buildIndex(
      [
        beatmapSet({ id: 'imported:a', alsoIn: ['lazer:9', 'stable:Folder', 'lazer:10'] }),
        beatmapSet({ id: 'stable:b' }),
        beatmapSet({ id: 'mystery:c', alsoIn: ['builtin:d'] }),
        beatmapSet({ id: 'no-source' }),
      ],
      [],
    );
    expect(index.sets.map((set) => set.sources)).toEqual([
      ['imported', 'lazer', 'stable'],
      ['stable'],
      [],
      [],
    ]);
    expect(index.sets.map((set) => set.id)).toEqual([
      'imported:a',
      'stable:b',
      'mystery:c',
      'no-source',
    ]);
    expect(index.sourceCounts).toEqual({
      stable: { sets: 2, replays: 0 },
      lazer: { sets: 1, replays: 0 },
      imported: { sets: 1, replays: 0 },
    });
  });

  it('reads unknown fields as null', () => {
    const info: DifficultyInfo = {
      ...beatmapSet().difficulties[0]!,
      lengthMs: 89_600,
      starRating: null,
      bpm: null,
    };
    const set = { ...beatmapSet({ dateAdded: null }), difficulties: [info] };
    const indexed = buildIndex([set], []).sets[0]!;
    expect(indexed.dateAdded).toBeNull();
    expect(indexed.difficulties[0]).toMatchObject({
      starRating: null,
      bpm: null,
      lengthSeconds: 89.6,
      replays: [],
      replayCount: 0,
      lastPlayed: null,
    });
    expect(indexed.replayCount).toBe(0);
    expect(indexed.lastPlayed).toBeNull();
    const withNulls = buildIndex(
      [beatmapSet({ dateAdded: null }, [{ starRating: null, bpm: null }])],
      [],
    ).sets[0]!;
    expect(withNulls.dateAdded).toBeNull();
    expect(withNulls.difficulties[0]).toMatchObject({ starRating: null, bpm: null });
  });

  it('orders difficulties by star rating when every one has one', () => {
    const set = beatmapSet({}, [
      { version: 'C', starRating: 5, ar: 7 },
      { version: 'A', starRating: 2, ar: 9 },
      { version: 'B', starRating: 5, ar: 6 },
    ]);
    const versions = buildIndex([set], []).sets[0]!.difficulties.map((d) => d.info.version);
    expect(versions).toEqual(['A', 'B', 'C']);
  });

  it('orders by AR, OD, then object count while star ratings are missing', () => {
    const set = beatmapSet({}, [
      { version: 'D', starRating: 1, ar: 9, od: 8, objectCount: 1 },
      { version: 'C', starRating: null, ar: 9, od: 7, objectCount: 900 },
      { version: 'B', starRating: 9, ar: 9, od: 7, objectCount: 800 },
      { version: 'A', starRating: 2, ar: 5, od: 9, objectCount: 9 },
    ]);
    const versions = buildIndex([set], []).sets[0]!.difficulties.map((d) => d.info.version);
    expect(versions).toEqual(['A', 'B', 'C', 'D']);
  });

  it('keys difficulties by set and MD5, and lists a repeated MD5 once', () => {
    const index = buildIndex(
      [
        beatmapSet({ id: 'stable:1' }, [{ version: 'Hard' }, { version: 'Hard' }]),
        beatmapSet({ id: 'lazer:1' }, [{ version: 'Hard' }]),
      ],
      [],
    );
    expect(index.sets[0]!.difficulties).toHaveLength(1);
    expect([...index.difficulties.keys()]).toEqual([
      difficultyKey('stable:1', md5('Hard')),
      difficultyKey('lazer:1', md5('Hard')),
    ]);
    const difficulty = index.difficulties.get(difficultyKey('lazer:1', md5('Hard')))!;
    expect(difficulty.setId).toBe('lazer:1');
    expect(index.sets[1]!.difficulties[0]).toBe(difficulty);
  });

  it('folds the searchable text and keeps fields apart', () => {
    // Decomposed accents, as some file systems store names; folding composes them.
    const extra = 'Éxtra'.normalize('NFD');
    const set = beatmapSet({ id: 'lazer:5', title: 'CAFÉ'.normalize('NFD'), artist: 'Ärtist' }, [
      { version: extra, creator: 'MAPPER' },
    ]);
    const index = buildIndex([set], [replay({ id: 'lazer:r', beatmapMd5: md5(extra) })]);
    const indexed = index.sets[0]!;
    expect(indexed.searchText).toBe('café\närtist\nlazer\nplayer');
    expect(indexed.difficulties[0]!.searchText).toBe(`éxtra\nmapper\n${md5(extra)}`);
  });
});

describe('matching replays', () => {
  const MD5 = md5('Normal');

  it('puts a replay under the set of its own source', () => {
    const sets = [
      beatmapSet({ id: 'imported:1' }),
      beatmapSet({ id: 'stable:1' }),
      beatmapSet({ id: 'lazer:1' }),
    ];
    const index = buildIndex(sets, [
      replay({ id: 'lazer:r' }),
      replay({ id: 'stable:r' }),
      replay({ id: 'builtin:r' }),
      replay({ id: 'nowhere' }),
    ]);
    expect(index.replays.map((r) => r.difficulty?.setId)).toEqual([
      'lazer:1',
      'stable:1',
      'imported:1',
      'imported:1',
    ]);
  });

  it('prefers imported, then stable, then lazer for another source', () => {
    const stableAndLazer = [beatmapSet({ id: 'lazer:1' }), beatmapSet({ id: 'stable:1' })];
    const index = buildIndex(stableAndLazer, [replay({ id: 'imported:r' })]);
    expect(index.replays[0]!.difficulty?.setId).toBe('stable:1');
    const lazerOnly = buildIndex([beatmapSet({ id: 'lazer:1' })], [replay({ id: 'stable:r' })]);
    expect(lazerOnly.replays[0]!.difficulty?.setId).toBe('lazer:1');
    const unknownOnly = buildIndex([beatmapSet({ id: 'x' })], [replay({ id: 'stable:r' })]);
    expect(unknownOnly.replays[0]!.difficulty?.setId).toBe('x');
  });

  it('lists replays of no listed beatmap as unmatched, in the given order', () => {
    const index = buildIndex(
      [beatmapSet()],
      [
        replay({ id: 'imported:1', beatmapMd5: md5('other') }),
        replay({ id: 'imported:2' }),
        replay({ id: 'imported:3', beatmapMd5: null }),
      ],
    );
    expect(index.replays.map((r) => r.id)).toEqual(['imported:1', 'imported:2', 'imported:3']);
    expect(index.unmatchedReplays.map((r) => r.id)).toEqual(['imported:1', 'imported:3']);
    expect(index.unmatchedReplays.every((r) => r.difficulty === null)).toBe(true);
    expect(index.replays[1]!.difficulty?.key).toBe(difficultyKey('imported:1', MD5));
  });

  it('lists a difficulty replays best first and sums them per set', () => {
    const index = buildIndex(
      [beatmapSet({}, [{}, { version: 'Hard' }])],
      [
        replay({ id: 'imported:b', score: 500, timestamp: 10 }),
        replay({ id: 'imported:c', score: 900, timestamp: 5 }),
        replay({ id: 'imported:a', score: 500, timestamp: 10 }),
        replay({ id: 'imported:d', score: 500, timestamp: 30 }),
        replay({ id: 'imported:e', beatmapMd5: md5('Hard'), score: 1, timestamp: 40 }),
      ],
    );
    const set = index.sets[0]!;
    const normal = index.difficulties.get(difficultyKey('imported:1', MD5))!;
    expect(normal.replays.map((r) => r.id)).toEqual([
      'imported:c',
      'imported:d',
      'imported:a',
      'imported:b',
    ]);
    expect(normal.replayCount).toBe(4);
    expect(normal.lastPlayed).toBe(30);
    expect(normal.replays[0]!.difficulty).toBe(normal);
    expect(set.replayCount).toBe(5);
    expect(set.lastPlayed).toBe(40);
  });

  it('adds the players of a set replays to its searchable text', () => {
    const index = buildIndex(
      [beatmapSet()],
      [
        replay({ playerName: '  Ann  ' }),
        replay({ playerName: 'Bob' }),
        replay({ playerName: 'Ann' }),
      ],
    );
    expect(index.sets[0]!.searchText).toBe('song\nartist\nimported\nann\nbob');
    expect(index.sets[0]!.searchTextWithoutPlayers).toBe('song\nartist\nimported');
  });

  it('counts replays in every source they are in', () => {
    const index = buildIndex(
      [],
      [
        replay({ id: 'imported:1', alsoIn: ['stable:1', 'lazer:1'] }),
        replay({ id: 'stable:2' }),
        replay({ id: 'unknown' }),
      ],
    );
    expect(index.replays.map((r) => r.sources)).toEqual([
      ['imported', 'stable', 'lazer'],
      ['stable'],
      [],
    ]);
    expect(index.sourceCounts).toEqual({
      stable: { sets: 0, replays: 2 },
      lazer: { sets: 0, replays: 1 },
      imported: { sets: 0, replays: 1 },
    });
  });
});

describe('replay fields', () => {
  it('trims the player name and treats a blank one as unknown', () => {
    expect(indexedReplay({ playerName: '  Someone ' }).player).toBe('Someone');
    expect(indexedReplay({ playerName: '   ' }).player).toBeNull();
    expect(indexedReplay({ playerName: null }).player).toBeNull();
  });

  it('takes accuracy from the file, or works it out from the counts', () => {
    expect(indexedReplay({ accuracy: 0.9876 }).accuracy).toBe(0.9876);
    expect(indexedReplay({ counts: counts(80, 15, 5) }).accuracy).toBeCloseTo(
      (80 * 300 + 15 * 100 + 5 * 50) / (100 * 300),
    );
    expect(indexedReplay({ counts: counts(0) }, 0).accuracy).toBe(1);
  });

  it('reads star rating and pp, unknown when absent', () => {
    expect(indexedReplay({ starRating: 6.1, pp: 312.5 })).toMatchObject({
      starRating: 6.1,
      pp: 312.5,
    });
    expect(indexedReplay({ starRating: null, pp: null })).toMatchObject({
      starRating: null,
      pp: null,
    });
    expect(indexedReplay({})).toMatchObject({ starRating: null, pp: null });
  });

  it('folds its searchable text: player, beatmap MD5 and file name', () => {
    expect(
      indexedReplay({ playerName: ' ÅB ', beatmapMd5: md5('x'), fileName: 'My Play.OSR' })
        .searchText,
    ).toBe(`åb\n${md5('x')}\nmy play.osr`);
    expect(indexedReplay({ playerName: null, beatmapMd5: null, fileName: 'f' }).searchText).toBe(
      '\n\nf',
    );
  });
});

describe('grades', () => {
  const grade = (n300: number, n100 = 0, n50 = 0, miss = 0, mods = [{ acronym: 'CL' }]) =>
    indexedReplay({ counts: counts(n300, n100, n50, miss), mods }, 0).grade;

  it('takes the grade from the file when it has one', () => {
    expect(indexedReplay({ rank: 'A', counts: counts(100) }).grade).toBe('A');
    expect(indexedReplay({ rank: 'SH', counts: counts(1, 0, 0, 99) }).grade).toBe('SH');
  });

  it("follows core's grade on the header counts", () => {
    expect(grade(100)).toBe('X');
    expect(grade(91, 9)).toBe('S');
    expect(grade(91, 8, 1)).toBe('S'); // 1 % 50s is allowed
    expect(grade(950, 40, 10)).toBe('S');
    expect(grade(950, 39, 11)).toBe('A'); // more than 1 % 50s
    expect(grade(91, 7, 2)).toBe('A');
    expect(grade(90, 10)).toBe('A'); // n300 exactly 90 % is not over 90 %
    expect(grade(95, 4, 0, 1)).toBe('A'); // over 90 % with a miss
    expect(grade(81, 19)).toBe('A');
    expect(grade(85, 14, 0, 1)).toBe('B');
    expect(grade(80, 20)).toBe('B');
    expect(grade(71, 29)).toBe('B');
    expect(grade(75, 24, 0, 1)).toBe('C');
    expect(grade(61, 39)).toBe('C');
    expect(grade(60, 40)).toBe('D');
    expect(grade(0)).toBe('X'); // nothing judged: full accuracy, as core grades it
  });

  it('gives silver grades with HD or FL, as the player does', () => {
    expect(grade(100, 0, 0, 0, [{ acronym: 'HD' }])).toBe('XH');
    expect(grade(95, 5, 0, 0, [{ acronym: 'hd' }])).toBe('SH');
    expect(grade(100, 0, 0, 0, [{ acronym: 'FL' }])).toBe('XH');
    expect(grade(95, 5, 0, 0, [{ acronym: 'FL' }])).toBe('SH');
    expect(grade(85, 15, 0, 0, [{ acronym: 'FL' }])).toBe('A');
    expect(grade(85, 15, 0, 0, [{ acronym: 'HD' }])).toBe('A');
    expect(grade(95, 5, 0, 0, [{ acronym: 'HR' }])).toBe('S');
  });
});

describe('failed plays', () => {
  it('are those graded F by the file', () => {
    const failed = indexedReplay({ rank: 'F', counts: counts(25, 0, 0, 25) });
    expect(failed).toMatchObject({ failed: true, grade: 'F', progress: 0.5 });
  });

  it('judge fewer objects than the difficulty has when the file gives no grade', () => {
    const failed = indexedReplay({ counts: counts(30, 5, 3, 2) }, 160);
    expect(failed).toMatchObject({ failed: true, grade: 'F', progress: 0.25 });
    const full = indexedReplay({ counts: counts(150, 5, 3, 2) }, 160);
    expect(full).toMatchObject({ failed: false, progress: null });
  });

  it('are not guessed for a graded play or an unknown beatmap', () => {
    expect(indexedReplay({ rank: 'B', counts: counts(10) }, 160)).toMatchObject({
      failed: false,
      grade: 'B',
      progress: null,
    });
    const index = buildIndex([], [replay({ counts: counts(10) })]);
    expect(index.replays[0]).toMatchObject({ failed: false, grade: 'X', progress: null });
    const unknown = buildIndex([], [replay({ rank: 'F' })]);
    expect(unknown.replays[0]).toMatchObject({ failed: true, grade: 'F', progress: null });
  });

  it('went on to the end when the file says so, and then have no progress', () => {
    const went = indexedReplay({ rank: 'F', continuedAfterFail: true, counts: counts(150) }, 150);
    expect(went).toMatchObject({ failed: true, wentOn: true, grade: 'F', progress: null });
    // Without the mark the same counts are a play that ended at the last object.
    const plain = indexedReplay({ rank: 'F', counts: counts(150) }, 150);
    expect(plain).toMatchObject({ failed: true, wentOn: false, progress: 1 });
    expect(indexedReplay({ rank: 'B', counts: counts(150) }, 150).wentOn).toBe(false);
  });

  it('keep progress within 0 to 1', () => {
    expect(indexedReplay({ rank: 'F', counts: counts(150) }, 100).progress).toBe(1);
    expect(indexedReplay({ rank: 'F', counts: counts(0) }, 0).progress).toBeNull();
  });
});

describe('players', () => {
  it('lists named players by replay count, then name, ignoring case', () => {
    const names = ['bob', 'Ann', 'carl', 'ann', 'Bob', 'Carl', 'carl', null, ' '];
    const index = buildIndex(
      [],
      names.map((playerName, i) => replay({ id: `imported:${i}`, playerName })),
    );
    expect(index.players).toEqual([
      { name: 'carl', count: 2 },
      { name: 'Ann', count: 1 },
      { name: 'ann', count: 1 },
      { name: 'Bob', count: 1 },
      { name: 'bob', count: 1 },
      { name: 'Carl', count: 1 },
    ]);
  });
});
