/**
 * Several leaderboards of one difficulty as one: a player once, by their better score, ranked
 * in the order asked for, by the rules of the play's client.
 */
import { describe, expect, it } from 'vitest';
import type { OsuScore } from '../src/api-osu.ts';
import { LEADERBOARD_SIZE } from '../src/api-osu.ts';
import {
  fullBoardLimits,
  mergeLeaderboards,
  rankingOrder,
} from '../src/widgets/leaderboard-merge.ts';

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

/** Every score is kept. */
const ALL = { sd: true, pf: true };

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
    const byScore = mergeLeaderboards(boards, 'score', 'lazer', ALL);
    expect(users(byScore)).toEqual([1, 2]);
    expect(byScore.scores[0]!.scoreId).toBe(3);
    // By pp each player keeps their best pp; the list stays by score, as the website's is.
    const byPp = mergeLeaderboards(boards, 'pp', 'lazer', ALL);
    expect(users(byPp)).toEqual([1, 2]);
    expect(byPp.scores[0]!.scoreId).toBe(1);
  });

  it('keeps the score met first when a player has two of the same value', () => {
    const boards = [[score({ user: 1, total: 500 }, 1)], [score({ user: 1, total: 500 }, 2)]];
    expect(mergeLeaderboards(boards, 'score', 'lazer', ALL).scores[0]!.scoreId).toBe(1);
  });

  it('keeps equal scores of different players in the order the boards list them', () => {
    const boards = [
      [score({ user: 3, total: 500 }), score({ user: 1, total: 500 })],
      [score({ user: 2, total: 500 })],
    ];
    expect(users(mergeLeaderboards(boards, 'score', 'lazer', ALL))).toEqual([3, 1, 2]);
  });

  it('ranks a lazer play by the total score', () => {
    const boards = [
      [
        score({ user: 1, total: 100, legacy: 900 }),
        score({ user: 2, total: 300, legacy: null }),
        score({ user: 3, total: 200, legacy: 100 }),
      ],
    ];
    expect(users(mergeLeaderboards(boards, 'score', 'lazer', ALL))).toEqual([2, 3, 1]);
  });

  it("ranks a stable play by stable's score and leaves out scores without one", () => {
    const boards = [
      [
        score({ user: 1, total: 100, legacy: 900 }),
        score({ user: 2, total: 300, legacy: null }),
        score({ user: 3, total: 200, legacy: 1000 }),
      ],
    ];
    expect(users(mergeLeaderboards(boards, 'score', 'stable', ALL))).toEqual([3, 1]);
  });

  it('lets a stable play keep a player by the score they set in stable', () => {
    // The player's better total is a lazer score (no stable score): the stable one is kept.
    const boards = [
      [score({ user: 1, total: 900, legacy: null }, 1)],
      [score({ user: 1, total: 100, legacy: 700 }, 2)],
    ];
    const merged = mergeLeaderboards(boards, 'score', 'stable', ALL);
    expect(merged.scores.map((entry) => entry.scoreId)).toEqual([2]);
  });

  it('ranks by pp for every client, keeping a lazer-only score for a stable play', () => {
    const boards = [
      [
        score({ user: 1, pp: null }),
        score({ user: 2, pp: 50, legacy: null }),
        score({ user: 3, pp: 70 }),
      ],
    ];
    for (const client of ['stable', 'lazer'] as const) {
      const merged = mergeLeaderboards(boards, 'pp', client, ALL);
      expect(merged.order).toBe('pp');
      expect([...users(merged)].sort()).toEqual([1, 2, 3]);
    }
  });

  it('lists the kept scores by score, so that the first ones of a board are the best by score', () => {
    const boards = [
      [
        score({ user: 1, total: 900, pp: 10 }, 1),
        score({ user: 2, total: 800, pp: 30 }, 2),
        score({ user: 3, total: 700, pp: 20 }, 3),
      ],
    ];
    expect(users(mergeLeaderboards(boards, 'pp', 'lazer', ALL))).toEqual([1, 2, 3]);
  });

  it('falls back to pp when a score has no total', () => {
    const boards = [
      [
        score({ user: 1, total: Number.NaN, pp: 10 }),
        score({ user: 2, total: 500, pp: 20 }),
        score({ user: 3, total: 900, pp: 5 }),
      ],
    ];
    const merged = mergeLeaderboards(boards, 'score', 'lazer', ALL);
    expect(merged.order).toBe('pp');
    expect(users(merged)).toEqual([2, 1, 3]);
    expect(rankingOrder(boards[0]!, 'score', 'lazer')).toBe('pp');
    expect(rankingOrder(boards[0]!, 'pp', 'lazer')).toBe('pp');
    expect(rankingOrder([score({ user: 1 })], 'score', 'lazer')).toBe('score');
  });

  it('falls back to score when pp is asked for and no score has any', () => {
    // A map that is not ranked or approved (loved, qualified): the website gives no pp at all.
    const boards = [
      [
        score({ user: 1, pp: null, total: 500 }),
        score({ user: 2, pp: null, total: 900 }),
        score({ user: 3, pp: null, total: 700 }),
      ],
    ];
    const merged = mergeLeaderboards(boards, 'pp', 'lazer', ALL);
    expect(merged.order).toBe('score');
    expect(users(merged)).toEqual([2, 3, 1]);
    // For a stable play by stable's score.
    const stable = [
      [score({ user: 1, pp: null, legacy: 10 }), score({ user: 2, pp: null, legacy: 30 })],
    ];
    expect(users(mergeLeaderboards(stable, 'pp', 'stable', ALL))).toEqual([2, 1]);
    expect(rankingOrder(boards[0]!, 'pp', 'lazer')).toBe('score');
    expect(rankingOrder(boards[0]!, 'score', 'lazer')).toBe('score');
  });

  it("ranks by score when the play's own pp is unknown, if the scores have totals to rank by", () => {
    const boards = [
      [score({ user: 1, pp: 10, total: 500 }), score({ user: 2, pp: 20, total: 900 })],
    ];
    expect(rankingOrder(boards[0]!, 'pp', 'lazer')).toBe('pp');
    // The play has no pp to place among the scores' pp: by score.
    expect(rankingOrder(boards[0]!, 'pp', 'lazer', false)).toBe('score');
    expect(rankingOrder(boards[0]!, 'score', 'lazer', false)).toBe('score');
    // Nothing to rank by score: the pp stays what was asked, a board is never left empty.
    const noTotals = [score({ user: 1, pp: 10, total: Number.NaN })];
    expect(rankingOrder(noTotals, 'pp', 'lazer', false)).toBe('pp');
  });

  it('does not fall back to a score a stable play cannot be ranked by', () => {
    // Scores set only in lazer: they have the standardised total but no stable score, and a
    // stable play leaves all of them out: a board by score would have no rows.
    const lazerOnly = [
      score({ user: 1, pp: null, total: 500, legacy: null }),
      score({ user: 2, pp: null, total: 900, legacy: null }),
    ];
    expect(rankingOrder(lazerOnly, 'pp', 'stable')).toBe('pp');
    expect(rankingOrder(lazerOnly, 'score', 'stable')).toBe('pp');
    expect(rankingOrder(lazerOnly, 'pp', 'lazer')).toBe('score');
    expect(users(mergeLeaderboards([lazerOnly], 'pp', 'stable', ALL))).toEqual([1, 2]);
    // One stable score is enough: the others are left out of a board by score, as always.
    const mixed = [...lazerOnly, score({ user: 3, pp: null, total: 100, legacy: 700 })];
    expect(rankingOrder(mixed, 'pp', 'stable')).toBe('score');
    expect(users(mergeLeaderboards([mixed], 'pp', 'stable', ALL))).toEqual([3]);
  });

  it('keeps ranking by pp while some score has pp, and when the totals are missing too', () => {
    const some = [score({ user: 1, pp: null }), score({ user: 2, pp: 40 })];
    expect(rankingOrder(some, 'pp', 'lazer')).toBe('pp');
    // Nothing to rank by pp, but nothing to rank by score either: pp stays what was asked.
    const neither = [score({ user: 1, pp: null, total: Number.NaN })];
    expect(rankingOrder(neither, 'pp', 'lazer')).toBe('pp');
    // A board without scores has nothing to decide by.
    expect(rankingOrder([], 'pp', 'lazer')).toBe('pp');
    expect(rankingOrder([], 'score', 'lazer')).toBe('score');
  });

  it('keeps the first hundred of the merged players', () => {
    const board = Array.from({ length: LEADERBOARD_SIZE + 30 }, (_, index) =>
      score({ user: index + 1, total: 1_000_000 - index }),
    );
    const merged = mergeLeaderboards(
      [board.slice(0, LEADERBOARD_SIZE - 10), board.slice(LEADERBOARD_SIZE - 20)],
      'score',
      'lazer',
      ALL,
    );
    expect(merged.scores).toHaveLength(LEADERBOARD_SIZE);
    expect(users(merged)).toEqual(Array.from({ length: LEADERBOARD_SIZE }, (_, i) => i + 1));
  });

  it('is empty without boards or scores', () => {
    expect(mergeLeaderboards([], 'score', 'lazer', ALL)).toEqual({
      scores: [],
      order: 'score',
      limits: [],
    });
    expect(mergeLeaderboards([[], []], 'pp', 'stable', ALL).scores).toEqual([]);
  });

  it('puts a replaced score where the better one was met when values tie', () => {
    const boards = [
      [score({ user: 1, total: 500 }, 1)],
      [score({ user: 2, total: 700 }, 2)],
      [score({ user: 1, total: 700 }, 3)],
    ];
    expect(users(mergeLeaderboards(boards, 'score', 'lazer', ALL))).toEqual([2, 1]);
  });
});

describe('mergeLeaderboards with the SD and PF switches', () => {
  const boards = [
    [
      score({ user: 1, total: 900, mods: ['DT', 'SD'] }, 1),
      score({ user: 2, total: 800, mods: ['DT', 'PF'] }, 2),
      score({ user: 3, total: 700, mods: ['DT', 'CL'] }, 3),
    ],
    [
      score({ user: 4, total: 600, mods: ['DT'] }, 4),
      score({ user: 1, total: 100, mods: ['DT'] }, 5),
    ],
  ];
  const ids = (merged: { scores: OsuScore[] }): number[] => merged.scores.map((s) => s.scoreId);

  it('keeps every score with both switches on', () => {
    expect(ids(mergeLeaderboards(boards, 'score', 'lazer', ALL))).toEqual([1, 2, 3, 4]);
  });

  it('leaves out the scores with SD when SD is off', () => {
    const merged = mergeLeaderboards(boards, 'score', 'lazer', { sd: false, pf: true });
    // Player 1 falls back to their other score instead of vanishing.
    expect(ids(merged)).toEqual([2, 3, 4, 5]);
  });

  it('leaves out the scores with PF when PF is off', () => {
    const merged = mergeLeaderboards(boards, 'score', 'lazer', { sd: true, pf: false });
    expect(ids(merged)).toEqual([1, 3, 4]);
  });

  it('leaves out both when both are off, and never leaves out CL', () => {
    const merged = mergeLeaderboards(boards, 'score', 'lazer', { sd: false, pf: false });
    expect(ids(merged)).toEqual([3, 4, 5]);
  });

  it('leaves out a player whose only score has SD', () => {
    const only = [[score({ user: 9, mods: ['SD'] }, 9)]];
    expect(mergeLeaderboards(only, 'score', 'lazer', { sd: false, pf: true }).scores).toEqual([]);
  });
});

describe('mergeLeaderboards: where more scores may exist', () => {
  const full = (from: number, total: (index: number) => number) =>
    Array.from({ length: LEADERBOARD_SIZE }, (_, index) =>
      score({ user: from + index, total: total(index) }, from + index),
    );

  it('has no limit when every request came back short', () => {
    const short = Array.from({ length: LEADERBOARD_SIZE - 1 }, (_, i) =>
      score({ user: i + 1, total: 1000 - i }),
    );
    expect(mergeLeaderboards([short, short.slice(0, 5)], 'score', 'lazer', ALL).limits).toEqual([]);
    expect(fullBoardLimits([short])).toEqual([]);
  });

  it('names the last score of each request that came back full, and only those', () => {
    const a = full(1, (i) => 900_000 - i);
    const b = full(1000, (i) => 800_000 - i);
    const short = [score({ user: 5000, total: 100 }, 5000)];
    const merged = mergeLeaderboards([a, short, b], 'score', 'lazer', ALL);
    expect(merged.limits.map((entry) => entry.scoreId)).toContain(a.at(-1)!.scoreId);
    expect(merged.limits.map((entry) => entry.scoreId)).toContain(b.at(-1)!.scoreId);
    expect(merged.limits.map((entry) => entry.scoreId)).not.toContain(5000);
  });

  it('also names the last kept score when the merged list was cut to the size of a leaderboard', () => {
    const a = full(1, (i) => 900_000 - i);
    const b = full(1000, (i) => 899_999 - i);
    const merged = mergeLeaderboards([a, b], 'score', 'lazer', ALL);
    expect(merged.scores).toHaveLength(LEADERBOARD_SIZE);
    expect(merged.limits.map((entry) => entry.scoreId)).toContain(merged.scores.at(-1)!.scoreId);
  });

  it('names the last of a full request even when its player is dropped from the merge', () => {
    const a = full(1, (i) => 900_000 - i);
    const last = a.at(-1)!;
    // The same player has a better score in the other request: the last of `a` is not kept.
    const b = [score({ user: last.user.userId, total: 950_000 }, 7777)];
    const merged = mergeLeaderboards([a, b], 'score', 'lazer', ALL);
    expect(merged.scores.map((entry) => entry.scoreId)).not.toContain(last.scoreId);
    expect(merged.limits.map((entry) => entry.scoreId)).toEqual([last.scoreId]);
  });
});
