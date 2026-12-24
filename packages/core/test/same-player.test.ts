import { describe, expect, it } from 'vitest';
import { UNKNOWN_PLAYER, boardRows, isRowOfPlayer } from '../src/index.ts';
import type { LeaderboardRow, LeaderboardSource, LocalRow, OsuScore } from '../src/index.ts';

const local = (name: string, at = 0): LocalRow => ({
  id: `r:0000000${at}`,
  name,
  source: 'stable',
  client: 'stable',
  score: 100 - at,
  accuracy: 1,
  combo: 1,
  misses: 0,
  mods: [],
  grade: 'S',
  pp: 100 - at,
});
const website = (userId: number, username: string): OsuScore =>
  ({
    scoreId: userId,
    legacyScoreId: null,
    user: { userId, username },
    mods: [],
    statistics: { miss: 0 },
    maxCombo: 1,
    accuracy: 1,
    rank: 'S',
    pp: 1,
    totalScore: 1,
    legacyTotalScore: 1,
  }) as unknown as OsuScore;

const rowOf = (source: Partial<LeaderboardSource>): LeaderboardRow =>
  boardRows({ scores: [], order: 'pp', ...source }, { client: 'stable' })[0]!.row;
const mine = (row: LeaderboardRow, userId: number | null, name: string): boolean =>
  isRowOfPlayer(row, { userId, name });

describe('whether a row is the player’s of the play', () => {
  it('compares the ids where both are known, whatever the names say', () => {
    const row = rowOf({ scores: [website(7, 'New name')] });
    expect(mine(row, 7, 'Old name')).toBe(true);
    expect(mine(row, 8, 'New name')).toBe(false);
  });

  it('compares the names where an id is missing, in any case and without spaces around them', () => {
    for (const row of [rowOf({ local: [local('Mine')] }), rowOf({ scores: [website(7, 'Mine')] })])
      expect(mine(row, null, ' MINE ')).toBe(true);
    expect(mine(rowOf({ local: [local('Mine')] }), 7, 'mine')).toBe(true);
    expect(mine(rowOf({ local: [local('Mine')] }), 7, 'other')).toBe(false);
  });

  it('goes by the name in the file, not by one typed for the row', () => {
    const typed = (from: string, to: string): LeaderboardRow =>
      rowOf({
        local: [local(from)],
        rows: { edits: { 'r:00000000': { name: to } }, added: [] },
      });
    expect(typed('Mine', 'Other').username).toBe('Other');
    expect(mine(typed('Mine', 'Other'), null, 'Mine')).toBe(true);
    expect(mine(typed('Other', 'Mine'), null, 'Mine')).toBe(false);
  });

  it('gives a replay that names nobody to nobody', () => {
    const row = rowOf({ local: [local(UNKNOWN_PLAYER)] });
    expect(mine(row, null, '')).toBe(false);
    expect(mine(row, null, UNKNOWN_PLAYER)).toBe(false);
  });

  it('leaves a row the clip added out, and always has the play’s own', () => {
    const added = {
      id: '1',
      name: 'Mine',
      score: 1,
      accuracy: 1,
      combo: 1,
      mods: '',
      pp: 1,
    };
    const row = rowOf({ rows: { edits: {}, added: [added] } } as Partial<LeaderboardSource>);
    expect(row.username).toBe('Mine');
    expect(mine(row, null, 'Mine')).toBe(false);
    expect(mine({ ...row, live: true }, null, '')).toBe(true);
  });
});
