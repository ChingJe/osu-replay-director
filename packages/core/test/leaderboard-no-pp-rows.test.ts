/**
 * A score the website gives no pp for, ranked by pp: it stands below every score that has pp, and
 * the play never passes it; the play is above it only by beating a score that has pp.
 */
import { describe, expect, it } from 'vitest';
import type { OsuScore } from '../src/api-osu.ts';
import { mergeLeaderboards } from '../src/widgets/leaderboard-merge.ts';
import { liveLeaderboard, livePlace, livePlaceKnown } from '../src/widgets/leaderboard.ts';
import { leaderboardPlaces, playEndPlace } from '../src/widgets/leaderboard-places.ts';
import type { BoardRows } from '../src/widgets/board-rows.ts';
import type { LocalRow } from '../src/widgets/local-rows.ts';
import type { LeaderboardSource } from '../src/widgets/widget-data.ts';
import { sceneOnline } from '../src/scenes/scene-online.ts';
import { sampleScore } from '../../../test-support/scene-data.ts';
import { onlineInput } from '../../../test-support/scene-online-input.ts';
import { QUERY, RECORD, score, sources } from './leaderboard-fixtures.ts';

const LIVE = {
  score: 850_000,
  accuracy: 0.98,
  combo: 10,
  maxCombo: 10,
  misses: 0,
  health: 1,
  grade: 'A' as const,
};

const noPp = (name: string, total: number): OsuScore => ({ ...score(name, 0, total), pp: null });

/** 99 scores of 441 pp and above (the lowest is 441), then one without pp: a board of 100 that came back full. */
function fullBoard(): LeaderboardSource {
  const above = Array.from({ length: 98 }, (_, i) => score(`P${i}`, 546 - i, 2_000_000 - i));
  const lowest = score('P98', 441, 1_500_000);
  const last = noPp('Unknown', 1_000_000);
  return { scores: [...above, lowest, last], limits: [last], order: 'pp' };
}

/** The live row's rank and the names of the rows after it, from the live leaderboard. */
function standing(source: LeaderboardSource, pp: number) {
  const board = liveLeaderboard(source, sources({ leaderboard: source }), LIVE, pp, 'A');
  const at = board.rows.findIndex((row) => row.live);
  return { board, at, rank: board.liveRank, after: board.rows.slice(at + 1) };
}

describe('a score without pp on a board ranked by pp', () => {
  it('has the play no place when it beats no score that has pp', () => {
    const source = fullBoard();
    expect(livePlace(source, sources(), 300)).toBe(100);
    expect(livePlaceKnown(source, sources(), 300)).toBe(false);
    const { board, rank } = standing(source, 300);
    expect(rank).toBeNull();
    // The score without pp stays 100th, with the play shown below the board.
    expect(board.rows).toHaveLength(101);
    expect(board.rows[99]).toMatchObject({ username: 'Unknown', rank: 100, pp: null });
    expect(board.rows[100]).toMatchObject({ live: true, rank: null });
  });

  it('puts the play above every score without pp once it beats a score that has pp', () => {
    const source = fullBoard();
    expect(livePlace(source, sources(), 445)).toBe(98);
    const { board, rank, after } = standing(source, 445);
    expect(rank).toBe(99);
    // The 441 pp score is 100th, and the score without pp is the 101st: off a board of 100.
    expect(after.map((row) => `${row.username}:${row.rank}`)).toEqual([
      'P98:100',
      'Unknown:101',
    ]);
    expect(board.rows).toHaveLength(101);
  });

  it('never lets the play pass it, whatever the play’s pp is below the last score with pp', () => {
    const source = fullBoard();
    for (const pp of [0, 1, 150, 440.9, 441]) {
      expect(livePlace(source, sources(), pp)).toBe(100);
    }
    expect(livePlace(source, sources(), 441.1)).toBe(98);
  });

  it('keeps the website’s order among the scores without pp', () => {
    const scores = [
      score('A', 300, 900_000),
      noPp('First', 800_000),
      score('B', 200, 700_000),
      noPp('Second', 600_000),
    ];
    const source: LeaderboardSource = { scores, order: 'pp' };
    const names = standing(source, 250).board.rows.map((row) => row.username);
    expect(names).toEqual(['A', 'Player', 'B', 'First', 'Second']);
    // A play that beats no score with pp stands below the ones without too.
    expect(standing(source, 100).board.rows.map((row) => row.username)).toEqual([
      'A',
      'B',
      'First',
      'Second',
      'Player',
    ]);
    expect(standing(source, 100).rank).toBe(5);
  });

  it('is the same for a replay of the library and a row the clip added', () => {
    const replay: LocalRow = {
      id: 'r:00000001',
      name: 'Replay',
      source: 'imported',
      client: 'lazer',
      score: 500_000,
      accuracy: 0.9,
      combo: 50,
      misses: 1,
      mods: [],
      grade: 'A',
      pp: null,
    };
    const added: BoardRows = {
      edits: {},
      added: [
        {
          id: 'x',
          name: 'Added',
          score: 400_000,
          accuracy: 0.9,
          combo: 40,
          mods: '',
          pp: null,
          grade: 'A',
          misses: 0,
        },
      ],
    };
    const source: LeaderboardSource = {
      scores: [score('A', 300, 900_000)],
      order: 'pp',
      local: [replay],
      rows: added,
    };
    expect(standing(source, 50).board.rows.map((row) => row.username)).toEqual([
      'A',
      'Replay',
      'Added',
      'Player',
    ]);
    expect(standing(source, 350).board.rows.map((row) => row.username)).toEqual([
      'Player',
      'A',
      'Replay',
      'Added',
    ]);
  });

  it('gives a score a place once a pp is typed for it', () => {
    const source: LeaderboardSource = {
      ...fullBoard(),
      rows: { edits: { 's:1000000': { pp: 320 } }, added: [] },
    };
    expect(livePlace(source, sources(), 300)).toBe(100);
    expect(livePlace(source, sources(), 330)).toBe(99);
  });

  it('changes the place during a play at the moment the play passes the last score with pp', () => {
    const source = fullBoard();
    const play = sources({
      leaderboard: source,
      performance: {
        ...sources().performance!,
        points: [
          { time: 1000, starRating: 1, pp: 300, fcPp: 500 },
          { time: 2000, starRating: 1, pp: 445, fcPp: 500 },
        ],
      },
    });
    expect(leaderboardPlaces(play, RECORD, QUERY)).toEqual([
      { time: Number.NEGATIVE_INFINITY, place: 100, known: false },
      { time: 2000, place: 98, known: true },
    ]);
    expect(playEndPlace(play, RECORD, QUERY)).toBe(99);
  });

  it('is the place of the results card', () => {
    const withPp = Array.from({ length: 99 }, (_, i) =>
      sampleScore(i === 98 ? 441 : 546 - i, { userId: 100 + i, beatmapId: 9001 }),
    );
    const last = { ...sampleScore(0, { userId: 1, beatmapId: 9001 }), pp: null };
    const place = (pp: number) =>
      sceneOnline(
        onlineInput({
          leaderboard: [...withPp, last],
          leaderboardLimits: [last],
          leaderboardOrder: 'pp',
          pp,
        }),
      )!.leaderboardRank;
    expect(place(300)).toBeNull();
    expect(place(445)).toBe(99);
  });

  it('leaves a board whose scores all have pp as it was', () => {
    const source: LeaderboardSource = {
      scores: [score('A', 300, 900_000), score('B', 200, 700_000)],
      order: 'pp',
    };
    expect(standing(source, 250).rank).toBe(2);
    expect(standing(source, 100).rank).toBe(3);
    expect(standing(source, 300).rank).toBe(2);
  });

  it('ranks by score where no score has pp', () => {
    const scores = [noPp('A', 900_000), noPp('B', 700_000)];
    const merged = mergeLeaderboards([scores], 'pp', 'lazer', { sd: true, pf: true });
    expect(merged.order).toBe('score');
    const source: LeaderboardSource = { scores: merged.scores, order: merged.order };
    expect(livePlace(source, sources(), 800_000)).toBe(1);
  });
});
