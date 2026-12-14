import { describe, expect, it } from 'vitest';
import type { LeaderboardRow } from '@ord/core';
import { leaderboardRowItems } from '../src/render/pack/leaderboard-items.ts';

function row(total: number | null): LeaderboardRow {
  return {
    rank: 1,
    username: 'Fake Player',
    userId: 5,
    pp: 321,
    score: 321,
    total,
    accuracy: 0.98,
    maxCombo: 100,
    misses: 0,
    mods: ['HD'],
    grade: 'S',
    live: false,
  };
}

describe('the rows of a leaderboard as items', () => {
  it('gives the score in the units of the order and the total score apart', () => {
    const [item] = leaderboardRowItems([row(1_234_567)], null, 'lazer');
    expect(item).toMatchObject({ score: 321, 'score.total': 1_234_567 });
  });

  it('gives no total for a score that has none', () => {
    const [item] = leaderboardRowItems([row(null)], null, 'stable');
    expect(item!['score.total']).toBeNull();
  });

  it('writes the accuracy without the percent sign, as released styles expect (they add it)', () => {
    const [stable] = leaderboardRowItems([{ ...row(null), accuracy: 0.9876 }], null, 'stable');
    expect(stable!['accuracy.text']).toBe('98.76');
    expect(stable!['rank.text']).toBe('1');
  });
});
