/**
 * The places the play's row takes on the leaderboard over a play (`leaderboardPlaces`), all of
 * them, and the timeline made from them for a leaderboard that follows the play
 * (`leaderboardPlaceSource`): made once for a leaderboard, made again for another.
 */
import { describe, expect, it } from 'vitest';
import { leaderboardMoments } from '../src/widgets/leaderboard-moments.ts';
import { leaderboardPlaces, placeInputs } from '../src/widgets/leaderboard-places.ts';
import type { PlaceInputs } from '../src/widgets/leaderboard-places.ts';
import type { WidgetSources } from '../src/widgets/widget-data.ts';
import { leaderboardPlaceSource } from '../src/style-packs/run/place-source.ts';
import { STYLE_PACK_LIMITS } from '../src/style-packs/limits.ts';
import { RECORD, SCORES, score, sources } from './leaderboard-fixtures.ts';

const START = Number.NEGATIVE_INFINITY;

describe('the places of the play’s row', () => {
  it('list the place and whether it is known at each change, the first before anything', () => {
    // pp 0, 5, 40 are below all of 60, 100 and 130; 70 is above Charlie, 120 above Alpha.
    expect(leaderboardPlaces(sources(), RECORD)).toEqual([
      { time: START, place: 3, known: true },
      { time: 2500, place: 2, known: true },
      { time: 3000, place: 1, known: true },
    ]);
  });

  it('are the moments with their play values left out', () => {
    for (const board of [sources(), sources({ leaderboard: { scores: SCORES, order: 'score' } })]) {
      expect(leaderboardMoments(board, RECORD).map((moment) => moment.time)).toEqual(
        leaderboardPlaces(board, RECORD).map((place) => place.time),
      );
    }
  });

  it('are all of them, where the moments are held to a limit', () => {
    const count = STYLE_PACK_LIMITS.historyStates + 700;
    const points = Array.from({ length: count }, (_, i) => ({
      time: i,
      starRating: 1,
      pp: i % 2 === 0 ? 10 : 200,
      fcPp: 200,
    }));
    const swing = sources({ performance: { ...sources().performance!, points } });
    expect(leaderboardMoments(swing, RECORD)).toHaveLength(STYLE_PACK_LIMITS.historyStates);
    // The first is the place before the first point, at minus infinity, and no change is lost.
    expect(leaderboardPlaces(swing, RECORD).length).toBeGreaterThan(count - 2);
  });

  it('mark where the place becomes known: the row passes the lowest row of a full board', () => {
    // A full request's last score is not the line: the place is unknown only below every row.
    const crossing = sources({
      performance: {
        ...sources().performance!,
        points: [
          { time: 1000, starRating: 1, pp: 40, fcPp: 120 },
          { time: 2000, starRating: 1, pp: 65, fcPp: 120 },
        ],
      },
      leaderboard: { scores: SCORES, limits: [score('Echo', 50, 123)], order: 'pp' },
    });
    expect(leaderboardPlaces(crossing, RECORD)).toEqual([
      { time: START, place: 3, known: false },
      { time: 2000, place: 2, known: true },
    ]);
  });

  it('are found among the rows the size leaves', () => {
    const many = Array.from({ length: 60 }, (_, i) => score(`S${i}`, 100 + i, 1_000_000 - i));
    const board = (size: 50 | 100) => sources({ leaderboard: { scores: many, order: 'pp', size } });
    // The play ends with 120 pp: above S0 to S19 only. Its place is the same either way, but the
    // 50 rows leave the play below every one of them before it, and the 60 do not.
    expect(leaderboardPlaces(board(100), RECORD)).toEqual([
      { time: START, place: 60, known: true },
      { time: 3000, place: 40, known: true },
    ]);
    expect(leaderboardPlaces(board(50), RECORD)).toEqual([
      { time: START, place: 50, known: false },
      { time: 3000, place: 30, known: true },
    ]);
  });

  it('stop where the play is marked failed', () => {
    expect(leaderboardPlaces(sources({ markedFailTime: 2700 }), RECORD).at(-1)).toEqual({
      time: 2500,
      place: 2,
      known: true,
    });
  });

  it('are none without a leaderboard', () => {
    expect(leaderboardPlaces(sources({ leaderboard: null }), RECORD)).toEqual([]);
  });
});

describe('the timeline made for a leaderboard', () => {
  it('is not there until the leaderboard is', () => {
    let current = sources({ leaderboard: null });
    const source = leaderboardPlaceSource(RECORD);
    expect(source(current)).toBeNull();
    current = sources();
    expect(source(current)).not.toBeNull();
  });

  it('is not there without sources', () => {
    expect(leaderboardPlaceSource(RECORD)(null)).toBeNull();
  });

  it('is made once for the same leaderboard, also when the pictures arrive', () => {
    const board = sources();
    let current = board;
    const source = leaderboardPlaceSource(RECORD);
    const first = source(current);
    // Loading the pictures makes new sources of the same leaderboard.
    current = { ...board, avatars: [{ userId: 1, sha256: 'a'.repeat(64) }] };
    expect(source(current)).toBe(first);
  });

  it('is made again when the leaderboard is replaced, by another one or another order', () => {
    let current = sources();
    const source = leaderboardPlaceSource(RECORD);
    const first = source(current);
    // The same scores, loaded again.
    current = sources({ leaderboard: { scores: [...SCORES], order: 'pp' } });
    const second = source(current);
    expect(second).not.toBe(first);
    // Sorted by score instead: the play's row has other places.
    current = sources({ leaderboard: { scores: SCORES, order: 'score' } });
    const third = source(current);
    expect(third).not.toBe(second);
    expect(third!.smoothed(2000, { duration: 0, places: 4, stretch: 3 }, 3)!.place).toBe(3);
    expect(second!.smoothed(2600, { duration: 0, places: 4, stretch: 3 }, 3)!.place).toBe(2);
  });

  it('is made again when the pp is calculated after the leaderboard is known', () => {
    const board = { scores: SCORES, order: 'pp' as const };
    let current = sources({ performance: null, leaderboard: board });
    const source = leaderboardPlaceSource(RECORD);
    const before = source(current);
    current = sources({ leaderboard: board });
    expect(source(current)).not.toBe(before);
  });

  it('is made again for a play that fails, since the pp stops there', () => {
    // Everything else the same: the one thing that changed is where the play failed.
    const base = sources();
    let current = base;
    const source = leaderboardPlaceSource(RECORD);
    const before = source(current);
    current = { ...base, markedFailTime: 2700 };
    const after = source(current);
    expect(after).not.toBe(before);
    expect(after!.smoothed(3500, { duration: 0, places: 4, stretch: 3 }, 3)!.place).toBe(2);
    expect(before!.smoothed(3500, { duration: 0, places: 4, stretch: 3 }, 3)!.place).toBe(1);
  });
});

describe('the inputs of the places', () => {
  // One change for each input, with the others left as they were: the places are made again.
  const changes: Record<keyof PlaceInputs, (base: WidgetSources) => WidgetSources> = {
    board: (base) => ({ ...base, leaderboard: { ...base.leaderboard! } }),
    scores: (base) => ({
      ...base,
      leaderboard: Object.assign(base.leaderboard!, { scores: [...base.leaderboard!.scores] }),
    }),
    limits: (base) => ({
      ...base,
      leaderboard: Object.assign(base.leaderboard!, { limits: [score('Echo', 50, 123)] }),
    }),
    size: (base) => ({
      ...base,
      leaderboard: Object.assign(base.leaderboard!, { size: 50 as const }),
    }),
    order: (base) => ({
      ...base,
      leaderboard: Object.assign(base.leaderboard!, { order: 'score' as const }),
    }),
    knownFrom: (base) => ({
      ...base,
      leaderboard: Object.assign(base.leaderboard!, { knownFrom: 80 }),
    }),
    performance: (base) => ({ ...base, performance: { ...base.performance! } }),
    failedAt: (base) => ({ ...base, markedFailTime: 2700 }),
    client: (base) => ({ ...base, client: 'stable' }),
  };

  it('are all covered here, so that a new input must get a case', () => {
    expect(Object.keys(placeInputs(sources())!).sort()).toEqual(Object.keys(changes).sort());
  });

  it.each(Object.keys(changes) as (keyof PlaceInputs)[])(
    'make the places again when %s changes',
    (input) => {
      const base = sources({ leaderboard: { scores: SCORES, order: 'pp' } });
      const source = leaderboardPlaceSource(RECORD);
      const before = source(base);
      expect(source(changes[input](base))).not.toBe(before);
    },
  );
});
