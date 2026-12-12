/**
 * When the live row of the leaderboard changes its place over a play (`leaderboardMoments`):
 * at the times the pp (or the score, by the leaderboard's order) takes it past a website score,
 * and nowhere else, however many times the pp itself changes.
 */
import { describe, expect, it } from 'vitest';
import { STYLE_PACK_LIMITS } from '../src/styles/style-pack-limits.ts';
import { leaderboardMoments } from '../src/widgets/leaderboard-moments.ts';
import { widgetFrameAt } from '../src/widgets/widget-data.ts';
import { QUERY, RECORD, SCORES, score, sources } from './leaderboard-fixtures.ts';

describe('the moments the live row changes its place', () => {
  it('are never more than the limit, however often the place changes', () => {
    // The pp swings above and below a score at every point.
    const points = Array.from({ length: STYLE_PACK_LIMITS.historyStates + 10 }, (_, i) => ({
      time: i,
      starRating: 1,
      pp: i % 2 === 0 ? 10 : 200,
      fcPp: 200,
    }));
    const swing = sources({
      performance: { ...sources().performance!, points },
    });
    expect(leaderboardMoments(swing, RECORD, QUERY)).toHaveLength(STYLE_PACK_LIMITS.historyStates);
  });

  it('start with the place before anything is judged, at minus infinity', () => {
    const [first] = leaderboardMoments(sources(), RECORD, QUERY);
    expect(first).toMatchObject({ time: Number.NEGATIVE_INFINITY });
    expect(first!.live).toMatchObject({
      score: 0,
      accuracy: 1,
      combo: 0,
      maxCombo: 0,
      misses: 0,
      health: 1,
    });
  });

  it('list each time the pp takes the row past a score, and not the other changes of pp', () => {
    // pp 0, 5, 40 are below all of 60, 100 and 130; 70 is above Charlie, 120 above Alpha.
    expect(leaderboardMoments(sources(), RECORD, QUERY).map((moment) => moment.time)).toEqual([
      Number.NEGATIVE_INFINITY,
      2500,
      3000,
    ]);
  });

  it('carry what the record has of the play at each moment', () => {
    const [, passed] = leaderboardMoments(sources(), RECORD, QUERY);
    expect(passed!.live).toEqual({
      score: 650_000,
      accuracy: 0.9,
      combo: 4,
      maxCombo: 30,
      misses: 2,
      health: 0.5,
      grade: 'A',
    });
  });

  it('stop where the play is marked failed', () => {
    const failed = leaderboardMoments(sources({ markedFailTime: 2700 }), RECORD, QUERY);
    expect(failed.map((moment) => moment.time)).toEqual([Number.NEGATIVE_INFINITY, 2500]);
  });

  it('follow the score in the score order', () => {
    const byScore = sources({ leaderboard: { scores: SCORES, order: 'score' } });
    // 100,000 and 650,000 are below Charlie's 700,000 (Charlie is third); 950,000 tops Alpha.
    expect(leaderboardMoments(byScore, RECORD, QUERY).map((moment) => moment.time)).toEqual([
      Number.NEGATIVE_INFINITY,
      3500,
    ]);
  });

  it('find the places the live row has in the frames of the same times', () => {
    const all = sources();
    for (const moment of leaderboardMoments(all, RECORD, QUERY)) {
      const rows = widgetFrameAt(all, moment.live, moment.time).board(QUERY)!.rows;
      const next = widgetFrameAt(all, moment.live, moment.time + 1).board(QUERY)!.rows;
      expect(rows.findIndex((row) => row.live)).toBe(next.findIndex((row) => row.live));
    }
  });

  it('include the time the place becomes known: the row passes the lowest row of a full board', () => {
    // A full request's last score of 50 pp is not the line: the place is unknown below every row
    // (the lowest is 60), so the rank turns from unknown to known as the row passes it.
    const limit = score('Echo', 50, 123);
    const crossing = sources({
      performance: {
        ...sources().performance!,
        points: [
          { time: 1000, starRating: 1, pp: 40, fcPp: 120 },
          { time: 2000, starRating: 1, pp: 65, fcPp: 120 },
        ],
      },
      leaderboard: { scores: SCORES, limits: [limit], order: 'pp' },
    });
    expect(leaderboardMoments(crossing, RECORD, QUERY).map((moment) => moment.time)).toEqual([
      Number.NEGATIVE_INFINITY,
      2000,
    ]);
    // Reaching exactly the lowest row's value is not passing it: the rank stays unknown.
    const tied = sources({
      performance: {
        ...sources().performance!,
        points: [
          { time: 1000, starRating: 1, pp: 40, fcPp: 120 },
          { time: 2000, starRating: 1, pp: 60, fcPp: 120 },
        ],
      },
      leaderboard: { scores: SCORES, limits: [limit], order: 'pp' },
    });
    expect(leaderboardMoments(tied, RECORD, QUERY).map((moment) => moment.time)).toEqual([
      Number.NEGATIVE_INFINITY,
    ]);
  });

  it('are none without a leaderboard', () => {
    expect(leaderboardMoments(sources({ leaderboard: null }), RECORD, QUERY)).toEqual([]);
  });

  it('are one for a leaderboard without scores', () => {
    const alone = leaderboardMoments(
      sources({ leaderboard: { scores: [], order: 'pp' } }),
      RECORD,
      QUERY,
    );
    expect(alone).toHaveLength(1);
  });
});
