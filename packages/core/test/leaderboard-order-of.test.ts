import { describe, expect, it } from 'vitest';
import { leaderboardOrderOf } from '../src/widgets/leaderboard-order.ts';

describe('leaderboardOrderOf', () => {
  it('keeps a way to rank and gives the fallback for anything else', () => {
    expect(leaderboardOrderOf('pp', 'score')).toBe('pp');
    expect(leaderboardOrderOf('score', 'pp')).toBe('score');
    expect(leaderboardOrderOf('PP', 'score')).toBe('score');
    expect(leaderboardOrderOf(undefined, 'pp')).toBe('pp');
    expect(leaderboardOrderOf(1, 'score')).toBe('score');
  });
});
