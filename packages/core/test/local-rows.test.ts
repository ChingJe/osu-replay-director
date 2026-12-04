/**
 * The library's replays as rows of a leaderboard (`localRowsOf`): the replays of the difficulty
 * only, the one being played left out, each replay once, the values of the replay's file; the mods
 * filter that limits them; and the check of the rows an export job keeps.
 */
import { describe, expect, it } from 'vitest';
import type { ReplayInfo } from '../src/api-library.ts';
import {
  DEFAULT_MODS_FILTER,
  MODS_OPTION_KEYS,
  localRowsFor,
  modsMatchFilter,
} from '../src/widgets/leaderboard-filter.ts';
import type { LeaderboardModsFilter } from '../src/widgets/leaderboard-filter.ts';
import { modsFilterFromOptions } from '../src/widgets/leaderboard-filter.ts';
import { LOCAL_ROW_LIMITS, UNKNOWN_PLAYER, localRowsOf } from '../src/widgets/local-rows.ts';
import { checkExportLocal } from '../src/export/check-job-parts.ts';
import type { LocalRow } from '../src/widgets/local-rows.ts';
import { firstProblem } from '../src/field-checks.ts';

const MD5 = '0123456789abcdef0123456789abcdef';
const OTHER_MD5 = 'fedcba9876543210fedcba9876543210';

/** A content id of 32 hex digits made from `n`. */
function hash(n: number): string {
  return n.toString(16).padStart(32, '0');
}

/** A replay of the difficulty `MD5`; what a test changes is given. */
function replay(n: number, change: Partial<ReplayInfo> = {}): ReplayInfo {
  return {
    id: `imported:${hash(n)}`,
    fileName: `${n}.osr`,
    beatmapMd5: MD5,
    playerName: `Player ${n}`,
    client: 'stable',
    version: 20_220_101,
    mods: [],
    timestamp: 0,
    counts: { n300: 90, n100: 8, n50: 1, geki: 0, katu: 0, miss: 1 },
    score: 1_000_000 + n,
    maxCombo: 200 + n,
    perfect: false,
    ...change,
  };
}

const mods = (...acronyms: string[]) => acronyms.map((acronym) => ({ acronym }));

describe('localRowsOf', () => {
  it('lists the replays of the difficulty with the values of their files', () => {
    const rows = localRowsOf(
      [replay(1, { pp: 123.4, mods: mods('HD', 'CL'), apiScoreId: 777 })],
      MD5,
      null,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: `r:${hash(1)}`,
      name: 'Player 1',
      source: 'imported',
      client: 'stable',
      score: 1_000_001,
      combo: 201,
      misses: 1,
      // Classic only marks a stable replay: it is not a mod of the play.
      mods: ['HD'],
      pp: 123.4,
      scoreId: 777,
    });
    // Stable's accuracy from the header counts: (300*90 + 100*8 + 50*1) / (300*100).
    expect(rows[0]!.accuracy).toBeCloseTo((27_000 + 800 + 50) / 30_000, 12);
    // No grade in the file: the one the counts give (90 % 300s, one 50, a miss: B).
    expect(rows[0]!.grade).toBe('B');
  });

  it('takes the accuracy and the grade a lazer file carries', () => {
    const [row] = localRowsOf(
      [replay(2, { client: 'lazer', accuracy: 0.9876, rank: 'S', id: `lazer:${hash(2)}` })],
      MD5,
      null,
    );
    expect(row).toMatchObject({ accuracy: 0.9876, grade: 'S', client: 'lazer', source: 'lazer' });
  });

  it('lists stable, lazer and imported replays alike', () => {
    const rows = localRowsOf(
      [
        replay(1, { id: `stable:${hash(1)}` }),
        replay(2, { id: `lazer:${hash(2)}`, client: 'lazer' }),
        replay(3),
      ],
      MD5,
      null,
    );
    expect(rows.map((row) => row.source)).toEqual(['stable', 'lazer', 'imported']);
  });

  it('leaves out the replay that is being played, under any source it is listed in', () => {
    const replays = [
      replay(1),
      replay(2, { id: `stable:${hash(2)}`, alsoIn: [`lazer:${hash(2)}`] }),
    ];
    expect(localRowsOf(replays, MD5, `imported:${hash(1)}`).map((row) => row.id)).toEqual([
      `r:${hash(2)}`,
    ]);
    // The same file under the id of another source is the same play (the id after the source is its
    // own).
    expect(localRowsOf(replays, MD5, `lazer:${hash(1)}`).map((row) => row.id)).toEqual([
      `r:${hash(2)}`,
    ]);
    expect(localRowsOf(replays, MD5, `lazer:${hash(2)}`).map((row) => row.id)).toEqual([
      `r:${hash(1)}`,
    ]);
    // Auto has no replay to leave out.
    expect(localRowsOf(replays, MD5, null)).toHaveLength(2);
  });

  it('lists only the replays of the difficulty named by the MD5', () => {
    const rows = localRowsOf(
      [replay(1), replay(2, { beatmapMd5: OTHER_MD5 }), replay(3, { beatmapMd5: null })],
      MD5,
      null,
    );
    expect(rows.map((row) => row.id)).toEqual([`r:${hash(1)}`]);
  });

  it('lists a file once however many times the library lists it', () => {
    const rows = localRowsOf(
      [replay(1), replay(1, { id: `stable:${hash(1)}` }), replay(2)],
      MD5,
      null,
    );
    expect(rows.map((row) => row.id)).toEqual([`r:${hash(1)}`, `r:${hash(2)}`]);
  });

  it('names a replay that names no player, and cuts a long name', () => {
    const rows = localRowsOf(
      [
        replay(1, { playerName: null }),
        replay(2, { playerName: '  ' }),
        replay(3, { playerName: 'W'.repeat(80) }),
        replay(4, { playerName: '東京'.repeat(30) }),
      ],
      MD5,
      null,
    );
    expect(rows[0]!.name).toBe(UNKNOWN_PLAYER);
    expect(rows[1]!.name).toBe(UNKNOWN_PLAYER);
    expect(rows[2]!.name).toBe('W'.repeat(LOCAL_ROW_LIMITS.name));
    // Cut at a character, not in the middle of one.
    expect(Array.from(rows[3]!.name)).toHaveLength(LOCAL_ROW_LIMITS.name);
  });

  it('skips a replay whose id is not the content id of a file, and caps the rows', () => {
    expect(localRowsOf([replay(1, { id: 'imported:not hex' })], MD5, null)).toEqual([]);
    expect(localRowsOf([replay(1, { id: 'broken' })], MD5, null)).toEqual([]);
    const many = Array.from({ length: LOCAL_ROW_LIMITS.rows + 20 }, (_, n) => replay(n + 1));
    expect(localRowsOf(many, MD5, null)).toHaveLength(LOCAL_ROW_LIMITS.rows);
  });

  it('gives no pp to a replay the library has none for', () => {
    const rows = localRowsOf([replay(1, { pp: null }), replay(2), replay(3, { pp: 0 })], MD5, null);
    expect(rows.map((row) => row.pp)).toEqual([null, null, 0]);
  });
});

describe('modsMatchFilter', () => {
  const filter = (options: Record<string, unknown>): LeaderboardModsFilter =>
    modsFilterFromOptions(options);

  it('lists everything for the global filter', () => {
    expect(modsMatchFilter(['HD', 'DT'], DEFAULT_MODS_FILTER, ['HR'])).toBe(true);
  });

  it('lists the replays with the mods of the replay for the same-as-replay filter', () => {
    const same = filter({ [MODS_OPTION_KEYS.mode]: 'replay' });
    expect(modsMatchFilter(['DT'], same, ['DT'])).toBe(true);
    // HD, SD, PF and Classic do not change the combination; NC is DT.
    expect(modsMatchFilter(['HD', 'NC'], same, ['DT', 'CL'])).toBe(true);
    expect(modsMatchFilter(['HR'], same, ['DT'])).toBe(false);
    expect(modsMatchFilter([], same, ['DT'])).toBe(false);
    expect(modsMatchFilter([], same, [])).toBe(true);
  });

  it('lists the picked combinations of a custom filter, NM included', () => {
    const custom = filter({
      [MODS_OPTION_KEYS.mode]: 'custom',
      [MODS_OPTION_KEYS.combos]: 'NM, HRDT',
    });
    expect(modsMatchFilter([], custom, [])).toBe(true);
    expect(modsMatchFilter(['DT', 'HR'], custom, [])).toBe(true);
    expect(modsMatchFilter(['DT'], custom, [])).toBe(false);
  });

  it('keeps HD, SD and PF plays only where the filter keeps them', () => {
    const base = { [MODS_OPTION_KEYS.mode]: 'custom', [MODS_OPTION_KEYS.combos]: 'DT' };
    expect(modsMatchFilter(['DT', 'HD'], filter(base), [])).toBe(true);
    expect(
      modsMatchFilter(['DT', 'HD'], filter({ ...base, [MODS_OPTION_KEYS.hd]: false }), []),
    ).toBe(false);
    expect(
      modsMatchFilter(['DT', 'SD'], filter({ ...base, [MODS_OPTION_KEYS.sd]: false }), []),
    ).toBe(false);
    expect(
      modsMatchFilter(['DT', 'PF'], filter({ ...base, [MODS_OPTION_KEYS.pf]: false }), []),
    ).toBe(false);
    expect(modsMatchFilter(['DT', 'PF'], filter(base), [])).toBe(true);
  });

  it('limits a set of rows, and leaves the same rows for the global filter', () => {
    const rows = localRowsOf(
      [replay(1, { mods: mods('DT') }), replay(2, { mods: mods('HR') })],
      MD5,
      null,
    );
    expect(localRowsFor(rows, DEFAULT_MODS_FILTER, [])).toBe(rows);
    const custom = filter({ [MODS_OPTION_KEYS.mode]: 'custom', [MODS_OPTION_KEYS.combos]: 'HR' });
    expect(localRowsFor(rows, custom, []).map((row) => row.id)).toEqual([`r:${hash(2)}`]);
  });
});

describe('checkExportLocal', () => {
  const rows: LocalRow[] = localRowsOf([replay(1, { pp: 50 }), replay(2)], MD5, null);
  const check = (value: unknown): string | null =>
    firstProblem(() => checkExportLocal(value, 'local'));

  it('accepts the rows made from a library', () => {
    expect(check({ rows })).toBeNull();
    expect(check({ rows: [] })).toBeNull();
  });

  it('refuses a row that is not what a replay gives', () => {
    expect(check({ rows: [{ ...rows[0]!, id: 'r:xyz' }] })).toContain('local.rows[0].id');
    expect(check({ rows: [{ ...rows[0]!, accuracy: 1.5 }] })).toContain('accuracy');
    expect(check({ rows: [{ ...rows[0]!, client: 'other' }] })).toContain('client');
    expect(check({ rows: [{ ...rows[0]!, mods: ['dt'] }] })).toContain('mods[0]');
    expect(check({ rows: [{ ...rows[0]!, extra: 1 }] })).toContain('local.rows[0]');
    expect(check({ rows: [{ ...rows[0]!, name: '' }] })).toContain('name');
    expect(check({ rows: [{ ...rows[0]!, pp: -1 }] })).toContain('pp');
  });

  it('refuses a replay twice and too many rows', () => {
    expect(check({ rows: [rows[0], rows[0]] })).toContain('different from the rows before');
    const many = Array.from({ length: LOCAL_ROW_LIMITS.rows + 1 }, () => rows[0]);
    expect(check({ rows: many })).toContain('local.rows');
    expect(check({})).toContain('rows');
  });
});
