/**
 * A mod set to a rate of its own (`DT(1.3x)`): the lists that write only its acronym keep a note of
 * it on the row (`rateMods`), so that a skin's icon, which would hide the rate, is not drawn for it.
 */
import { describe, expect, it } from 'vitest';
import { checkExportLocal } from '../src/export/check-job-parts.ts';
import { changedRate, changedRateAcronyms } from '../src/mods.ts';
import { boardRowEntries } from '../src/widgets/board-row-entries.ts';
import { liveLeaderboard } from '../src/widgets/leaderboard.ts';
import { localRowsOf } from '../src/widgets/local-rows.ts';
import type { ReplayInfo } from '../src/api-library.ts';
import { score, sources } from './leaderboard-fixtures.ts';

const RATE = { acronym: 'DT', settings: { speed_change: 1.3 } };
const DEFAULT_RATE = { acronym: 'DT', settings: { speed_change: 1.5 } };

describe('the mods set to a rate of their own', () => {
  it('are told from the mods that are not', () => {
    expect(changedRateAcronyms([{ acronym: 'HD' }, RATE])).toEqual(['DT']);
    expect(changedRateAcronyms([{ acronym: 'dt', settings: { speed_change: 1.3 } }])).toEqual([
      'DT',
    ]);
    expect(changedRateAcronyms([{ acronym: 'DT' }, DEFAULT_RATE, { acronym: 'HT' }])).toEqual([]);
  });

  it('are noted on the live row, on the website’s rows and on the local rows', () => {
    const live = liveLeaderboard(
      { scores: [], order: 'pp' },
      sources({ mods: [{ acronym: 'HD' }, RATE] }),
      { score: 1, accuracy: 1, combo: 1, maxCombo: 1, misses: 0, health: 1, grade: 'A' },
      10,
      'A',
    ).rows.find((row) => row.live)!;
    expect(live.mods).toEqual(['HD', 'DT']);
    expect(live.rateMods).toEqual(['DT']);
    expect(live.rate).toBe(1.3);
    for (const mods of [[], [{ acronym: 'DT' }], [DEFAULT_RATE], [{ acronym: 'HT' }]]) {
      expect(changedRate(mods), JSON.stringify(mods)).toBeNull();
      const usual = liveLeaderboard(
        { scores: [], order: 'pp' },
        sources({ mods }),
        { score: 1, accuracy: 1, combo: 1, maxCombo: 1, misses: 0, health: 1, grade: 'A' },
        10,
        'A',
      ).rows.find((row) => row.live)!;
      expect(usual).not.toHaveProperty('rate');
    }

    const website = {
      ...score('Alpha', 100, 900_000),
      mods: [{ acronym: 'DT', settings: { speed_change: 1.3 } }],
    };
    const [entry] = boardRowEntries({ scores: [website], order: 'pp' }, false);
    expect(entry!.row.mods).toEqual(['DT']);
    expect(entry!.row.rateMods).toEqual(['DT']);
    expect(entry!.row.rate).toBe(1.3);
    const [usual] = boardRowEntries(
      { scores: [{ ...website, mods: [DEFAULT_RATE] }], order: 'pp' },
      false,
    );
    expect(usual!.row).not.toHaveProperty('rate');

    const info = {
      id: `imported:${'1'.padStart(32, '0')}`,
      fileName: '1.osr',
      beatmapMd5: '0123456789abcdef0123456789abcdef',
      playerName: 'Player',
      client: 'lazer',
      version: 20_220_101,
      mods: [RATE, { acronym: 'HD' }],
      timestamp: 0,
      counts: { n300: 90, n100: 8, n50: 1, geki: 0, katu: 0, miss: 1 },
      score: 1,
      maxCombo: 1,
      perfect: false,
    } as ReplayInfo;
    const local = localRowsOf([info], '0123456789abcdef0123456789abcdef', null);
    expect(local[0]!.mods).toEqual(['DT', 'HD']);
    expect(local[0]!.rateMods).toEqual(['DT']);
    expect(local[0]!.rate).toBe(1.3);
    const [shown] = boardRowEntries({ scores: [], local, order: 'score' }, false);
    expect(shown!.row.rate).toBe(1.3);
    expect(
      localRowsOf(
        [{ ...info, mods: [{ acronym: 'DT' }] }],
        '0123456789abcdef0123456789abcdef',
        null,
      )[0],
    ).not.toHaveProperty('rateMods');
  });

  it('are part of a local row in an export job, and an old job without the note is as valid', () => {
    const row = {
      id: `r:${'a'.repeat(32)}`,
      name: 'Player',
      source: 'imported',
      client: 'lazer',
      score: 1,
      accuracy: 0.9,
      combo: 1,
      misses: 0,
      mods: ['DT'],
      grade: 'A',
      pp: null,
    };
    expect(() => checkExportLocal({ rows: [row] }, 'local')).not.toThrow();
    expect(() => checkExportLocal({ rows: [{ ...row, rateMods: ['DT'] }] }, 'local')).not.toThrow();
    expect(() =>
      checkExportLocal({ rows: [{ ...row, rateMods: ['not a mod'] }] }, 'local'),
    ).toThrow();
    expect(() => checkExportLocal({ rows: [{ ...row, rate: 1.3 }] }, 'local')).not.toThrow();
    for (const rate of [0, -1, 11, '1.3']) {
      expect(() => checkExportLocal({ rows: [{ ...row, rate }] }, 'local')).toThrow();
    }
  });
});
