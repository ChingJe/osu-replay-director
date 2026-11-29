/**
 * When the live row of the leaderboard changes its place over a play (`leaderboardMoments`):
 * at the times the pp (or the score, by the leaderboard's order) takes it past a website score,
 * and nowhere else, however many times the pp itself changes.
 */
import { describe, expect, it } from 'vitest';
import type { OsuScore } from '../src/api-osu.ts';
import type { PlayRecord } from '../src/hud/play-record.ts';
import { STYLE_PACK_LIMITS } from '../src/style-packs/limits.ts';
import { leaderboardMoments } from '../src/widgets/leaderboard-moments.ts';
import type { WidgetSources } from '../src/widgets/widget-data.ts';
import { widgetFrameAt } from '../src/widgets/widget-data.ts';

function score(name: string, pp: number, total: number): OsuScore {
  return {
    scoreId: total,
    legacyScoreId: null,
    user: { userId: total, username: name, countryCode: 'NZ', avatarUrl: null },
    beatmapId: 1,
    mods: [],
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
    maxCombo: 100,
    accuracy: 0.99,
    rank: 'S',
    pp,
    totalScore: total,
    legacyTotalScore: null,
    endedAt: 0,
    passed: true,
    hasReplay: false,
  };
}

const SCORES = [
  score('Alpha', 100, 900_000),
  score('Bravo', 130, 800_000),
  score('Charlie', 60, 700_000),
];

function sources(change: Partial<WidgetSources> = {}): WidgetSources {
  return {
    client: 'lazer',
    mods: [],
    clockRate: 1,
    firstObjectTime: 1000,
    lastObjectEnd: 4000,
    introStart: 0,
    bpm: [],
    difficulty: null,
    performance: {
      points: [
        { time: 1000, starRating: 1, pp: 5, fcPp: 120 },
        { time: 2000, starRating: 2, pp: 40, fcPp: 120 },
        { time: 2500, starRating: 3, pp: 70, fcPp: 120 },
        { time: 3000, starRating: 4, pp: 120, fcPp: 120 },
      ],
      finalPp: 120,
      fcPp: 120,
      ssPp: 120,
      calculatorVersion: 'test',
    },
    leaderboard: { scores: SCORES, order: 'pp' },
    player: null,
    playerName: 'Player',
    avatars: [],
    markedFailTime: null,
    sliderBreaks: 0,
    ...change,
  };
}

const RECORD = {
  scores: [
    { time: 1000, value: 100_000 },
    { time: 2000, value: 650_000 },
    { time: 3500, value: 950_000 },
  ],
  combos: [
    { time: 1000, value: 1 },
    { time: 2000, value: 30 },
    { time: 2500, value: 4 },
  ],
  accuracy: [{ time: 2000, value: 0.9 }],
  initialAccuracy: 1,
  health: [{ time: 2500, value: 0.5 }],
  initialHealth: 1,
  client: 'lazer',
} as unknown as PlayRecord;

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
    expect(leaderboardMoments(swing, RECORD)).toHaveLength(STYLE_PACK_LIMITS.historyStates);
  });

  it('start with the place before anything is judged, at minus infinity', () => {
    const [first] = leaderboardMoments(sources(), RECORD);
    expect(first).toMatchObject({ time: Number.NEGATIVE_INFINITY });
    expect(first!.live).toMatchObject({ score: 0, accuracy: 1, combo: 0, maxCombo: 0, health: 1 });
  });

  it('list each time the pp takes the row past a score, and not the other changes of pp', () => {
    // pp 0, 5, 40 are below all of 60, 100 and 130; 70 is above Charlie, 120 above Alpha.
    expect(leaderboardMoments(sources(), RECORD).map((moment) => moment.time)).toEqual([
      Number.NEGATIVE_INFINITY,
      2500,
      3000,
    ]);
  });

  it('carry what the record has of the play at each moment', () => {
    const [, passed] = leaderboardMoments(sources(), RECORD);
    expect(passed!.live).toEqual({
      score: 650_000,
      accuracy: 0.9,
      combo: 4,
      maxCombo: 30,
      health: 0.5,
      grade: 'A',
    });
  });

  it('stop where the play is marked failed', () => {
    const failed = leaderboardMoments(sources({ markedFailTime: 2700 }), RECORD);
    expect(failed.map((moment) => moment.time)).toEqual([Number.NEGATIVE_INFINITY, 2500]);
  });

  it('follow the score in the score order', () => {
    const byScore = sources({ leaderboard: { scores: SCORES, order: 'score' } });
    // 100,000 and 650,000 are below Charlie's 700,000 (Charlie is third); 950,000 tops Alpha.
    expect(leaderboardMoments(byScore, RECORD).map((moment) => moment.time)).toEqual([
      Number.NEGATIVE_INFINITY,
      3500,
    ]);
  });

  it('find the places the live row has in the frames of the same times', () => {
    const all = sources();
    for (const moment of leaderboardMoments(all, RECORD)) {
      const rows = widgetFrameAt(all, moment.live, moment.time).leaderboard!.rows;
      const next = widgetFrameAt(all, moment.live, moment.time + 1).leaderboard!.rows;
      expect(rows.findIndex((row) => row.live)).toBe(next.findIndex((row) => row.live));
    }
  });

  it('include the time the place becomes known, though the row stays where it is', () => {
    // A full request's last score of 50 pp is not among the rows; the row passes it from 40 to 55
    // without passing a row (the lowest is 60), so its rank turns from unknown to known there.
    const limit = score('Echo', 50, 123);
    const crossing = sources({
      performance: {
        ...sources().performance!,
        points: [
          { time: 1000, starRating: 1, pp: 40, fcPp: 120 },
          { time: 2000, starRating: 1, pp: 55, fcPp: 120 },
        ],
      },
      leaderboard: { scores: SCORES, limits: [limit], order: 'pp' },
    });
    expect(leaderboardMoments(crossing, RECORD).map((moment) => moment.time)).toEqual([
      Number.NEGATIVE_INFINITY,
      2000,
    ]);
    // Reaching exactly the limit's value is not passing it: the rank stays unknown.
    const tied = sources({
      performance: {
        ...sources().performance!,
        points: [
          { time: 1000, starRating: 1, pp: 40, fcPp: 120 },
          { time: 2000, starRating: 1, pp: 50, fcPp: 120 },
        ],
      },
      leaderboard: { scores: SCORES, limits: [limit], order: 'pp' },
    });
    expect(leaderboardMoments(tied, RECORD).map((moment) => moment.time)).toEqual([
      Number.NEGATIVE_INFINITY,
    ]);
  });

  it('are none without a leaderboard', () => {
    expect(leaderboardMoments(sources({ leaderboard: null }), RECORD)).toEqual([]);
  });

  it('are one for a leaderboard without scores', () => {
    const alone = leaderboardMoments(sources({ leaderboard: { scores: [], order: 'pp' } }), RECORD);
    expect(alone).toHaveLength(1);
  });
});
