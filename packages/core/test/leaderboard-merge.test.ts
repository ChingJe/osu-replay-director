/**
 * Several leaderboards of one difficulty as one: a player once, by their better score, ranked
 * in the order asked for, by the rules of the play's client.
 */
import { describe, expect, it } from 'vitest';
import type { OsuScore } from '../src/api-osu.ts';
import { LEADERBOARD_SIZE } from '../src/api-osu.ts';
import { mergeLeaderboards, rankingOrder } from '../src/widgets/leaderboard-merge.ts';

interface Fake {
  user: number;
  pp?: number | null;
  total?: number;
  legacy?: number | null;
  mods?: string[];
}

/** A made-up score; `id` tells scores of one player apart. */
function score(fake: Fake, id = 0): OsuScore {
  return {
    scoreId: id,
    legacyScoreId: null,
    user: {
      userId: fake.user,
      username: `Player ${fake.user}`,
      countryCode: null,
      avatarUrl: null,
    },
    beatmapId: 1,
    mods: (fake.mods ?? []).map((acronym) => ({ acronym })),
    statistics: {
      great: 1,
      ok: 0,
      meh: 0,
      miss: 0,
      largeTickHit: 0,
      largeTickMiss: 0,
      smallTickHit: 0,
      smallTickMiss: 0,
      sliderTailHit: 0,
    },
    maxCombo: 1,
    accuracy: 1,
    rank: 'S',
    pp: fake.pp === undefined ? 100 : fake.pp,
    totalScore: fake.total ?? 1_000_000,
    legacyTotalScore: fake.legacy === undefined ? null : fake.legacy,
    endedAt: 0,
    passed: true,
    hasReplay: false,
  };
}

const users = (merged: { scores: OsuScore[] }): number[] =>
  merged.scores.map((entry) => entry.user.userId);

describe('mergeLeaderboards', () => {
  it('keeps a player once, by their better score in the order', () => {
    const boards = [
      [
        score({ user: 1, total: 900_000, pp: 200 }, 1),
        score({ user: 2, total: 800_000, pp: 300 }, 2),
      ],
      [score({ user: 1, total: 950_000, pp: 150 }, 3)],
    ];
    const byScore = mergeLeaderboards(boards, 'score', 'lazer');
    expect(users(byScore)).toEqual([1, 2]);
    expect(byScore.scores[0]!.scoreId).toBe(3);
    const byPp = mergeLeaderboards(boards, 'pp', 'lazer');
    expect(users(byPp)).toEqual([2, 1]);
    expect(byPp.scores[1]!.scoreId).toBe(1);
  });

  it('keeps the score met first when a player has two of the same value', () => {
    const boards = [[score({ user: 1, total: 500 }, 1)], [score({ user: 1, total: 500 }, 2)]];
    expect(mergeLeaderboards(boards, 'score', 'lazer').scores[0]!.scoreId).toBe(1);
  });

  it('keeps equal scores of different players in the order the boards list them', () => {
    const boards = [
      [score({ user: 3, total: 500 }), score({ user: 1, total: 500 })],
      [score({ user: 2, total: 500 })],
    ];
    expect(users(mergeLeaderboards(boards, 'score', 'lazer'))).toEqual([3, 1, 2]);
  });

  it('ranks a lazer play by the total score', () => {
    const boards = [
      [
        score({ user: 1, total: 100, legacy: 900 }),
        score({ user: 2, total: 300, legacy: null }),
        score({ user: 3, total: 200, legacy: 100 }),
      ],
    ];
    expect(users(mergeLeaderboards(boards, 'score', 'lazer'))).toEqual([2, 3, 1]);
  });

  it("ranks a stable play by stable's score and leaves out scores without one", () => {
    const boards = [
      [
        score({ user: 1, total: 100, legacy: 900 }),
        score({ user: 2, total: 300, legacy: null }),
        score({ user: 3, total: 200, legacy: 1000 }),
      ],
    ];
    expect(users(mergeLeaderboards(boards, 'score', 'stable'))).toEqual([3, 1]);
  });

  it('lets a stable play keep a player by the score they set in stable', () => {
    // The player's better total is a lazer score (no stable score): the stable one is kept.
    const boards = [
      [score({ user: 1, total: 900, legacy: null }, 1)],
      [score({ user: 1, total: 100, legacy: 700 }, 2)],
    ];
    const merged = mergeLeaderboards(boards, 'score', 'stable');
    expect(merged.scores.map((entry) => entry.scoreId)).toEqual([2]);
  });

  it('ranks by pp for every client, a score without pp last', () => {
    const boards = [
      [
        score({ user: 1, pp: null }),
        score({ user: 2, pp: 50, legacy: null }),
        score({ user: 3, pp: 70 }),
      ],
    ];
    for (const client of ['stable', 'lazer'] as const) {
      expect(users(mergeLeaderboards(boards, 'pp', client))).toEqual([3, 2, 1]);
    }
  });

  it('falls back to pp when a score has no total', () => {
    const boards = [
      [
        score({ user: 1, total: Number.NaN, pp: 10 }),
        score({ user: 2, total: 500, pp: 20 }),
        score({ user: 3, total: 900, pp: 5 }),
      ],
    ];
    const merged = mergeLeaderboards(boards, 'score', 'lazer');
    expect(merged.order).toBe('pp');
    expect(users(merged)).toEqual([2, 1, 3]);
    expect(rankingOrder(boards[0]!, 'score')).toBe('pp');
    expect(rankingOrder(boards[0]!, 'pp')).toBe('pp');
    expect(rankingOrder([score({ user: 1 })], 'score')).toBe('score');
  });

  it('keeps the first fifty of the merged players', () => {
    const board = Array.from({ length: 80 }, (_, index) =>
      score({ user: index + 1, total: 1_000_000 - index }),
    );
    const merged = mergeLeaderboards([board.slice(0, 40), board.slice(30)], 'score', 'lazer');
    expect(merged.scores).toHaveLength(LEADERBOARD_SIZE);
    expect(users(merged)).toEqual(Array.from({ length: LEADERBOARD_SIZE }, (_, i) => i + 1));
  });

  it('is empty without boards or scores', () => {
    expect(mergeLeaderboards([], 'score', 'lazer')).toEqual({ scores: [], order: 'score' });
    expect(mergeLeaderboards([[], []], 'pp', 'stable').scores).toEqual([]);
  });

  it('merges the boards that answered when others failed (the caller leaves those out)', () => {
    const merged = mergeLeaderboards([[score({ user: 1 })]], 'score', 'lazer');
    expect(users(merged)).toEqual([1]);
  });
});
