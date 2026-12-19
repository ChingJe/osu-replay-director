/**
 * What the information widgets show (`widgetFrameAt`) at the edges of every field: before the
 * first point, after a fail, without the data; the live leaderboard in pp and in score order;
 * the beatmap's tempo; and the judgement snapshots `pp.play` is given (`scoreSnapshots`),
 * counted as osu!lazer would for stable and lazer plays.
 */
import { describe, expect, it } from 'vitest';
import type { OsuScore, OsuUser } from '../src/api-osu.ts';
import type { DifficultyPerformance, PlayPerformance } from '../src/api-performance.ts';
import type { TimingPoint } from '../src/beatmap/types.ts';
import { generateAutoInputs } from '../src/auto/auto.ts';
import { framesFromInputs } from '../src/game/frames.ts';
import { createGame } from '../src/game/game.ts';
import type { GameFrame } from '../src/game/types.ts';
import { framesWithUpdates } from '../src/game/updates.ts';
import { recordPlay } from '../src/hud/play-record.ts';
import type { AppliedMod } from '../src/mods.ts';
import { createRules } from '../src/rules/create.ts';
import { SampleSet } from '../src/types.ts';
import type { InputSource, RulesClient } from '../src/types.ts';
import { DEFAULT_BOARD_QUERY as Q } from '../src/widgets/board-query.ts';
import { beatmapBpm, scoreSnapshots, widgetFrameAt } from '../src/widgets/widget-data.ts';
import type { LeaderboardSource, LiveValues, WidgetSources } from '../src/widgets/widget-data.ts';
import { makeMap } from './game-helpers.ts';
import type { MapOptions } from './game-helpers.ts';
import { applied } from './mods.ts';

const LIVE: LiveValues = {
  score: 500_000,
  accuracy: 0.97,
  combo: 12,
  maxCombo: 40,
  misses: 3,
  health: 0.6,
  grade: 'A',
};

/** The engine's values once the play is marked failed. */
const LIVE_FAILED: LiveValues = { ...LIVE, grade: 'F' };

const DIFFICULTY: DifficultyPerformance = {
  starRating: 5.5,
  maxCombo: 300,
  ssPp: 250,
  timedStars: [
    { time: 1000, value: 1.2 },
    { time: 2000, value: 3.4 },
    { time: 3000, value: 5.5 },
  ],
  strains: { sectionMs: 400, startTime: 1000, skills: { aim: [1, 2, 3, 4, 5], speed: [1, 1, 1] } },
  calculatorVersion: '2025.1.1',
};

const PERFORMANCE: PlayPerformance = {
  points: [
    { time: 1000, starRating: 1.1, pp: 5, fcPp: 240 },
    { time: 2000, starRating: 3.3, pp: 40, fcPp: 200 },
    { time: 3000, starRating: 5.4, pp: 120, fcPp: 150 },
  ],
  finalPp: 120,
  fcPp: 150,
  ssPp: 240,
  calculatorVersion: '2025.1.1',
};

/** What a test changes of the sources; `leaderboard` is the one board every query is answered with. */
type SourcesChange = Partial<Omit<WidgetSources, 'boards'>> & {
  leaderboard?: LeaderboardSource | null;
};

function sources(change: SourcesChange = {}): WidgetSources {
  const { leaderboard = null, ...overrides } = change;
  return {
    client: 'stable',
    mods: [{ acronym: 'HD' }, { acronym: 'CL' }],
    clockRate: 1,
    firstObjectTime: 1000,
    lastObjectEnd: 3000,
    introStart: -1000,
    bpm: [
      { time: 0, value: 120 },
      { time: 2000, value: 180 },
    ],
    difficulty: DIFFICULTY,
    performance: PERFORMANCE,
    boards: () => leaderboard,
    player: null,
    playerName: 'Player',
    avatars: [],
    markedFailTime: null,
    sliderBreakTimes: [],
    ...overrides,
  };
}

describe('widgetFrameAt: progress', () => {
  it('is 0 in the intro, runs between the first object and the end of the last, then stays 1', () => {
    const at = (time: number) => widgetFrameAt(sources(), LIVE, time).progress;
    expect(at(0)).toEqual({ fraction: 0, elapsedMs: 0, totalMs: 2000, intro: true });
    expect(at(1000)).toEqual({ fraction: 0, elapsedMs: 0, totalMs: 2000, intro: false });
    expect(at(1500)).toEqual({ fraction: 0.25, elapsedMs: 500, totalMs: 2000, intro: false });
    expect(at(3000)).toEqual({ fraction: 1, elapsedMs: 2000, totalMs: 2000, intro: false });
    expect(at(9000)).toEqual({ fraction: 1, elapsedMs: 2000, totalMs: 2000, intro: false });
  });

  it('counts real time: at DT a second of the play is 1.5 seconds of the beatmap', () => {
    const progress = widgetFrameAt(sources({ clockRate: 1.5 }), LIVE, 2500).progress;
    expect(progress.elapsedMs).toBeCloseTo(1000, 10);
    expect(progress.totalMs).toBeCloseTo(2000 / 1.5, 10);
    expect(progress.fraction).toBe(0.75);
  });

  it('is full at once for a play whose only object has no length', () => {
    const one = sources({ firstObjectTime: 1000, lastObjectEnd: 1000 });
    expect(widgetFrameAt(one, LIVE, 999).progress.fraction).toBe(0);
    expect(widgetFrameAt(one, LIVE, 1000).progress).toEqual({
      fraction: 1,
      elapsedMs: 0,
      totalMs: 0,
      intro: false,
    });
  });
});

describe('widgetFrameAt: BPM', () => {
  it('is the timing point at or before the time as heard; before the first, the first one', () => {
    const at = (time: number, clockRate = 1) =>
      widgetFrameAt(sources({ clockRate }), LIVE, time).bpm;
    expect(at(-500)).toBe(120);
    expect(at(1999)).toBe(120);
    expect(at(2000)).toBe(180);
    expect(at(2000, 1.5)).toBe(270);
    expect(at(2000, 0.75)).toBe(135);
  });

  it('is null without timing points', () => {
    expect(widgetFrameAt(sources({ bpm: [] }), LIVE, 2000).bpm).toBeNull();
  });
});

describe('widgetFrameAt: pp and stars', () => {
  it("takes the play's points: 0 before the first, the last at or before the time after it", () => {
    const at = (time: number) => widgetFrameAt(sources(), LIVE, time);
    expect(at(999).pp).toEqual({ current: 0, fc: 150, ss: 240, fcNow: 240 });
    expect(at(999).stars).toBe(0);
    expect(at(1000).pp.current).toBe(5);
    expect(at(1000).stars).toBe(1.1);
    expect(at(2999).pp.current).toBe(40);
    expect(at(2999).stars).toBe(3.3);
    expect(at(1e9).pp.current).toBe(120);
  });

  it('takes the FC pp so far from the last point, the SS pp before the first', () => {
    const at = (time: number) => widgetFrameAt(sources(), LIVE, time).pp.fcNow;
    expect(at(-500)).toBe(240);
    expect(at(999)).toBe(240);
    expect(at(1000)).toBe(240);
    expect(at(1999)).toBe(240);
    expect(at(2000)).toBe(200);
    expect(at(2999)).toBe(200);
    expect(at(3000)).toBe(150);
    expect(at(1e9)).toBe(150);
  });

  it('stops the FC pp where the play is marked failed, and knows none without the play', () => {
    const failed = sources({ markedFailTime: 2500 });
    expect(widgetFrameAt(failed, LIVE, 2499).pp.fcNow).toBe(200);
    expect(widgetFrameAt(failed, LIVE_FAILED, 2500).pp.fcNow).toBe(200);
    expect(widgetFrameAt(failed, LIVE_FAILED, 9000).pp.fcNow).toBe(200);
    // Marked failed before the first point: the SS pp, as before it.
    const early = sources({ markedFailTime: 500 });
    expect(widgetFrameAt(early, LIVE_FAILED, 9000).pp.fcNow).toBe(240);
    // The difficulty alone has the SS pp but no judgements to project from.
    expect(widgetFrameAt(sources({ performance: null }), LIVE, 2500).pp.fcNow).toBeNull();
  });

  it("falls back to the difficulty's stars and SS pp without the play's", () => {
    const at = (time: number) => widgetFrameAt(sources({ performance: null }), LIVE, time);
    expect(at(999).stars).toBe(0);
    expect(at(2500).stars).toBe(3.4);
    expect(at(2500).pp).toEqual({ current: null, fc: null, ss: 250, fcNow: null });
  });

  it('knows nothing without either', () => {
    const frame = widgetFrameAt(sources({ performance: null, difficulty: null }), LIVE, 2500);
    expect(frame.stars).toBeNull();
    expect(frame.pp).toEqual({ current: null, fc: null, ss: null, fcNow: null });
    expect(frame.strainPosition).toBeNull();
  });

  it('stops the pp and the stars where the play is marked failed, while the clock runs on', () => {
    const failed = sources({ performance: null, markedFailTime: 2500 });
    const after = widgetFrameAt(failed, LIVE_FAILED, 2900);
    expect(after.grade).toBe('F');
    // The difficulty would say 3.4 → 5.5 at 3000; the stars stay at what was played.
    expect(widgetFrameAt(failed, LIVE_FAILED, 3500).stars).toBe(3.4);
    expect(after.progress.fraction).toBe(0.95);
    // Before the mark, and for a play that never failed, they follow the clock.
    expect(widgetFrameAt(failed, LIVE, 2499).stars).toBe(3.4);
    expect(widgetFrameAt(sources({ performance: null }), LIVE, 3500).stars).toBe(5.5);
    const withPlay = sources({ markedFailTime: 2500 });
    expect(widgetFrameAt(withPlay, LIVE_FAILED, 3500).pp.current).toBe(40);
    expect(widgetFrameAt(sources(), LIVE, 3500).pp.current).toBe(120);
  });

  it('keeps the live leaderboard row where the play was marked failed', () => {
    // A play that went on: the clock runs past the mark, the row's pp does not, so it cannot
    // overtake entries while the results say it has no place.
    const board = (time: number) =>
      widgetFrameAt(
        sources({ markedFailTime: 2500, leaderboard: { scores: SCORES, order: 'pp' } }),
        LIVE_FAILED,
        time,
      ).board(Q)!;
    const row = (time: number) => board(time).rows.find((entry) => entry.live)!;
    expect(row(2900).grade).toBe('F');
    expect(row(3500).pp).toBe(row(2900).pp);
    expect(row(3500).pp).toBe(40);
    expect(board(3500).liveRank).toBe(board(2900).liveRank);
  });

  it('takes the grade from the engine, not from the time of the fail', () => {
    // F is the engine's mark (`Game.grade`); the sources only say where the pp stop.
    const marked = sources({ markedFailTime: 2500 });
    expect(widgetFrameAt(marked, LIVE, 3500).grade).toBe('A');
    expect(widgetFrameAt(marked, LIVE_FAILED, 2499).grade).toBe('F');
  });
});

describe('widgetFrameAt: strain graph, health', () => {
  it("places the time over the longest skill's sections, clamped to the graph", () => {
    // Five sections of 400 ms from 1000: the graph covers 1000–3000.
    const at = (time: number) => widgetFrameAt(sources(), LIVE, time).strainPosition;
    expect(at(0)).toBe(0);
    expect(at(1000)).toBe(0);
    expect(at(2000)).toBe(0.5);
    expect(at(5000)).toBe(1);
  });

  it('is 0 for a graph without sections', () => {
    const empty = { ...DIFFICULTY, strains: { sectionMs: 400, startTime: 0, skills: {} } };
    expect(widgetFrameAt(sources({ difficulty: empty }), LIVE, 2000).strainPosition).toBe(0);
  });

  it("shows the engine's health", () => {
    expect(widgetFrameAt(sources(), LIVE, 2000).health).toBe(0.6);
  });
});

function websiteScore(
  name: string,
  pp: number | null,
  totalScore: number,
  legacyTotalScore: number | null,
): OsuScore {
  return {
    scoreId: totalScore,
    legacyScoreId: null,
    user: { userId: totalScore % 1000, username: name, countryCode: 'NZ', avatarUrl: null },
    beatmapId: 1,
    mods: [{ acronym: 'HR' }],
    statistics: {
      great: 100,
      ok: 2,
      meh: 0,
      miss: 1,
      largeTickHit: 0,
      largeTickMiss: 0,
      smallTickHit: 0,
      smallTickMiss: 0,
      sliderTailHit: 0,
    },
    maxCombo: 200,
    accuracy: 0.99,
    rank: 'S',
    pp,
    totalScore,
    legacyTotalScore,
    endedAt: 0,
    passed: true,
    hasReplay: true,
  };
}

/** The website's scores, best score first (as the website lists them). */
const SCORES = [
  websiteScore('Alpha', 100, 900_000, 9_000_000),
  websiteScore('Bravo', 130, 800_000, null),
  websiteScore('Charlie', 60, 700_000, 600_000),
  websiteScore('Delta', null, 600_000, 500_000),
];

describe('widgetFrameAt: the live leaderboard', () => {
  const PLAYER = { userId: 77, username: 'Player' } as OsuUser;

  function board(order: 'pp' | 'score', time: number, live = LIVE, client: RulesClient = 'stable') {
    const frame = widgetFrameAt(
      sources({ client, leaderboard: { scores: SCORES, order }, player: PLAYER }),
      live,
      time,
    );
    return frame.board(Q)!;
  }
  const names = (rows: { username: string }[]) => rows.map((row) => row.username);

  it('is null without the website', () => {
    expect(widgetFrameAt(sources(), LIVE, 2000).board(Q)).toBeNull();
  });

  it('ranks by pp: the website scores in pp order, the live row climbing as its pp grows', () => {
    // pp 0 before the first point: below every score, also the one without pp.
    const start = board('pp', 0);
    expect(names(start.rows)).toEqual(['Bravo', 'Alpha', 'Charlie', 'Delta', 'Player']);
    expect(start.liveRank).toBe(5);
    expect(start.rows.map((row) => row.rank)).toEqual([1, 2, 3, 4, 5]);
    // 5 or 40 pp is under every score that has pp, so under the one without pp as well.
    expect(board('pp', 1000).liveRank).toBe(5);
    expect(names(board('pp', 2000).rows)).toEqual(['Bravo', 'Alpha', 'Charlie', 'Delta', 'Player']);
    const end = board('pp', 3000);
    expect(names(end.rows)).toEqual(['Bravo', 'Player', 'Alpha', 'Charlie', 'Delta']);
    expect(end.liveRank).toBe(2);
    expect(end.rows[1]).toEqual({
      rank: 2,
      username: 'Player',
      userId: 77,
      pp: 120,
      score: 120,
      total: 500_000,
      accuracy: 0.97,
      maxCombo: 40,
      // The live row has the misses the play has so far.
      misses: 3,
      mods: ['HD', 'CL'],
      grade: 'A',
      live: true,
    });
    expect(end.rows[0]).toMatchObject({
      pp: 130,
      score: 130,
      misses: 1,
      mods: ['HR'],
      grade: SCORES[1]!.rank,
      live: false,
    });
  });

  it('places the live row by the pp the play has reached, with no easing of its own', () => {
    // The set packs write a gliding pp in the play's row, but the rows are ranked by the pp itself:
    // the row takes its place at the moment of the rise and does not wait for the number to arrive.
    const before = board('pp', 2999);
    expect(before.liveRank).toBe(5);
    expect(before.rows[4]!.pp).toBe(40);
    const after = board('pp', 3000);
    expect(after.liveRank).toBe(2);
    expect(after.rows[1]!.pp).toBe(120);
  });

  describe('where the board came back full and more scores exist below its rows', () => {
    // pp of the scores: Bravo 130, Alpha 100, Charlie 60, Delta none (0). The play's pp is 0 at
    // the start, 40 at 2000 and 120 at 3000. A place is unknown only below every row.
    const FULL = [SCORES[2]!];
    const frameAt = (limits: typeof SCORES, time: number, scores = SCORES, size?: 50 | 100) =>
      widgetFrameAt(
        sources({
          leaderboard: { scores, limits, order: 'pp', ...(size === undefined ? {} : { size }) },
          player: PLAYER,
        }),
        LIVE,
        time,
      ).board(Q)!;

    it('gives no rank to the live row below every row, and has no row under it', () => {
      // The play has no pp to rank among the rows with pp yet: below every row.
      const unknown = frameAt(FULL, 0);
      expect(unknown.liveRank).toBeNull();
      expect(names(unknown.rows)).toEqual(['Bravo', 'Alpha', 'Charlie', 'Delta', 'Player']);
      expect(unknown.rows.map((row) => row.rank)).toEqual([1, 2, 3, 4, null]);
      expect(unknown.rows[4]).toMatchObject({ live: true, rank: null });
    });

    it('does not know the place of a play under every row with pp, though a row without pp is listed', () => {
      // pp 40 is under Charlie's 60, the pp of the last score of the request, and a row without
      // pp is no row it has passed: the place is unknown, below every row. At 120 it is known.
      const unknown = frameAt(FULL, 2000);
      expect(unknown.liveRank).toBeNull();
      expect(names(unknown.rows)).toEqual(['Bravo', 'Alpha', 'Charlie', 'Delta', 'Player']);
      expect(unknown.rows.map((row) => row.rank)).toEqual([1, 2, 3, 4, null]);
      expect(frameAt(FULL, 3000).liveRank).toBe(2);
    });

    it('does not know a tie with the lowest row: it does not overtake', () => {
      const tie = widgetFrameAt(
        sources({
          performance: { ...PERFORMANCE, points: [{ time: 0, starRating: 1, pp: 60, fcPp: 60 }] },
          leaderboard: { scores: SCORES.slice(0, 3), limits: FULL, order: 'pp' },
        }),
        LIVE,
        10,
      ).board(Q)!;
      expect(tie.liveRank).toBeNull();
    });

    it('does not read the lasts of the requests for anything but whether the board is full', () => {
      // A last score with no pp, or none in a stable play'S score, says nothing about the rows.
      expect(frameAt([SCORES[3]!], 3000).liveRank).toBe(2);
      expect(frameAt([SCORES[1]!, SCORES[3]!], 2000).liveRank).toBeNull();
    });

    it('knows every rank when every request came back short', () => {
      expect(frameAt([], 0).liveRank).toBe(5);
      expect(frameAt([], 2000).liveRank).toBe(5);
    });

    it('reads the rows in the units of the order and the client', () => {
      // By score on a stable play: Alpha 9,000,000, Charlie 600,000, Delta 500,000 (Bravo has no
      // stable score).
      const byScore = (score: number) =>
        widgetFrameAt(
          sources({
            client: 'stable',
            leaderboard: { scores: SCORES, limits: FULL, order: 'score' },
            player: PLAYER,
          }),
          { ...LIVE, score },
          2000,
        ).board(Q)!.liveRank;
      expect(byScore(650_000)).toBe(2);
      expect(byScore(550_000)).toBe(3);
      expect(byScore(450_000)).toBeNull();
    });

    it('lists the first `size` scores as the website gave them and sorts those', () => {
      // The website's order is by score, the first to last; pp rises towards the last score.
      const many = Array.from({ length: 60 }, (_, i) =>
        websiteScore(`S${i}`, i, 1_000_000 - i, 1_000_000 - i),
      );
      const rows = (size: 50 | 100 | undefined) =>
        widgetFrameAt(
          sources({
            leaderboard: { scores: many, order: 'pp', ...(size === undefined ? {} : { size }) },
            player: PLAYER,
          }),
          LIVE,
          2000,
        ).board(Q)!.rows;
      const fifty = rows(50);
      expect(fifty).toHaveLength(51);
      // Rows 51 to 60 were cut before the sort: the best pp is S49's.
      expect(fifty[0]).toMatchObject({ username: 'S49', rank: 1 });
      expect(fifty.some((row) => row.username === 'S50')).toBe(false);
      // The play's 40 pp is above S39 and ties S40 (a tie does not overtake): S40 to S49 are
      // above it.
      expect(fifty.findIndex((row) => row.live)).toBe(10);
      const all = rows(100);
      expect(all).toHaveLength(61);
      expect(all[0]).toMatchObject({ username: 'S59', rank: 1 });
      // Without a size the board lists 100, as one stored without the option does.
      expect(rows(undefined).map((row) => row.username)).toEqual(all.map((row) => row.username));
    });

    it('is full where the size cut scores off, even when every request came back short', () => {
      const many = Array.from({ length: 60 }, (_, i) =>
        websiteScore(`S${i}`, 100 + i, 1_000_000 - i, 1_000_000 - i),
      );
      const at = (size: 50 | 100) =>
        widgetFrameAt(
          sources({ leaderboard: { scores: many, order: 'pp', size }, player: PLAYER }),
          LIVE,
          2000,
        ).board(Q)!;
      // 40 pp is below all 60 and below all of the first 50: unknown on a cut board; on the
      // whole board, which came back short, it is the 61st.
      expect(at(50).liveRank).toBeNull();
      expect(at(50).rows).toHaveLength(51);
      expect(at(100).liveRank).toBe(61);
    });

    it('knows the place of a play that is below the old line but above two rows (place 99)', () => {
      // 100 scores by score; the last by score has 500 pp. By pp the rows end with 500, 200 and
      // 100: a play with 300 pp is above two rows and has 98 above it.
      const pps = Array.from({ length: 100 }, (_, i) => 1000 - i);
      pps[97] = 200;
      pps[98] = 100;
      pps[99] = 500;
      const scores = pps.map((pp, i) => websiteScore(`S${i}`, pp, 2_000_000 - i, 2_000_000 - i));
      const frame = widgetFrameAt(
        sources({
          performance: { ...PERFORMANCE, points: [{ time: 0, starRating: 1, pp: 300, fcPp: 300 }] },
          leaderboard: { scores, limits: [scores[99]!], order: 'pp' },
          player: PLAYER,
        }),
        LIVE,
        10,
      ).board(Q)!;
      expect(frame.liveRank).toBe(99);
      expect(frame.rows.map((row) => row.rank).slice(97)).toEqual([98, 99, 100, 101]);
    });
  });

  it('does not overtake on a tie', () => {
    const tie = sources({
      performance: { ...PERFORMANCE, points: [{ time: 0, starRating: 1, pp: 100, fcPp: 100 }] },
      leaderboard: { scores: SCORES, order: 'pp' },
    });
    expect(widgetFrameAt(tie, LIVE, 10).board(Q)!.liveRank).toBe(3);
  });

  it("ranks a stable play by stable's scores only: a score set only in lazer is left out", () => {
    const at = (score: number) => board('score', 2000, { ...LIVE, score });
    // Alpha 9,000,000; Charlie 600,000; Delta 500,000; Bravo (lazer only) has no stable score.
    expect(names(at(0).rows)).toEqual(['Alpha', 'Charlie', 'Delta', 'Player']);
    expect(at(650_000).liveRank).toBe(2);
    expect(at(1_000_000).liveRank).toBe(2);
    expect(at(10_000_000).liveRank).toBe(1);
    expect(at(650_000).rows[1]).toMatchObject({ score: 650_000, live: true });
    expect(at(0).rows.map((row) => row.rank)).toEqual([1, 2, 3, 4]);
  });

  it('leaves only the live row on a stable play whose website scores are all lazer-only', () => {
    const lazerOnly = SCORES.map((score) => ({ ...score, legacyTotalScore: null }));
    const frame = widgetFrameAt(
      sources({
        client: 'stable',
        leaderboard: { scores: lazerOnly, order: 'score' },
        player: PLAYER,
      }),
      LIVE,
      2000,
    );
    expect(names(frame.board(Q)!.rows)).toEqual(['Player']);
    expect(frame.board(Q)!.liveRank).toBe(1);
  });

  it("ranks a lazer play by the website's standardised scores", () => {
    // Every score has a standardised total, a stable one's included, whatever its legacy total.
    const rows = board('score', 2000, { ...LIVE, score: 750_000 }, 'lazer').rows;
    expect(names(rows)).toEqual(['Alpha', 'Bravo', 'Player', 'Charlie', 'Delta']);
    expect(rows[0]!.score).toBe(900_000);
  });

  it('gives every row its total score, whatever the order', () => {
    const totals = (order: 'pp' | 'score', client: RulesClient) =>
      Object.fromEntries(
        board(order, 2000, { ...LIVE, score: 650_000 }, client).rows.map((row) => [
          row.username,
          row.total,
        ]),
      );
    // A stable play: stable's score, none for the score set only in lazer; the live row's own.
    const scored = { Alpha: 9_000_000, Charlie: 600_000, Delta: 500_000, Player: 650_000 };
    expect(totals('pp', 'stable')).toEqual({ ...scored, Bravo: null });
    // By score the board leaves that score out.
    expect(totals('score', 'stable')).toEqual(scored);
    // A lazer play: the standardised total of every score.
    const lazer = {
      Alpha: 900_000,
      Bravo: 800_000,
      Charlie: 700_000,
      Delta: 600_000,
      Player: 650_000,
    };
    expect(totals('pp', 'lazer')).toEqual(lazer);
    expect(totals('score', 'lazer')).toEqual(lazer);
    // By pp the `score` of a row is its pp; the total is not.
    const rows = board('pp', 2000, { ...LIVE, score: 650_000 }, 'lazer').rows;
    expect(rows.find((row) => row.username === 'Bravo')).toMatchObject({
      score: 130,
      total: 800_000,
    });
  });

  it('names no user for Auto and shows an unknown pp as such', () => {
    const auto = sources({
      playerName: 'Auto',
      performance: null,
      leaderboard: { scores: SCORES, order: 'pp' },
    });
    const live = widgetFrameAt(auto, LIVE, 2000)
      .board(Q)!
      .rows.find((row) => row.live)!;
    expect(live).toMatchObject({ username: 'Auto', userId: null, pp: null, score: 0 });
  });

  it('places the live row alone on an empty leaderboard', () => {
    const empty = sources({ leaderboard: { scores: [], order: 'score' } });
    expect(widgetFrameAt(empty, LIVE, 2000).board(Q)).toMatchObject({
      liveRank: 1,
      rows: [{ rank: 1, live: true, score: 500_000 }],
    });
  });
});

function timingPoint(time: number, beatLength: number, uninherited: boolean): TimingPoint {
  return {
    time,
    beatLength,
    meter: 4,
    sampleSet: SampleSet.Normal,
    sampleIndex: 0,
    volume: 100,
    uninherited,
    effects: 0,
  };
}

describe('beatmapBpm', () => {
  it('lists the uninherited points in time order, skipping green lines and broken ones', () => {
    expect(
      beatmapBpm([
        timingPoint(2000, 250, true),
        timingPoint(0, 500, true),
        timingPoint(500, -100, false),
        timingPoint(3000, 0, true),
        timingPoint(4000, Number.NaN, true),
        timingPoint(2000, 400, true),
      ]),
    ).toEqual([
      { time: 0, value: 120 },
      { time: 2000, value: 240 },
      { time: 2000, value: 150 },
    ]);
    expect(beatmapBpm([])).toEqual([]);
  });
});

// A slider from (100, 100) at 1000 with a tick at 1500 and its end near 1714, then a circle.
const MAP: MapOptions = {
  hitObjects: ['100,100,1000,2,0,L|300:100,1,200', '400,300,2500,1,0'],
};

function frame(time: number, keys: readonly InputSource[] = [], x = 100, y = 100): GameFrame {
  return { time, position: { x, y }, keys };
}

/** One run of the whole play, as the player makes it, and its snapshots. */
function play(
  client: RulesClient,
  mods: AppliedMod[],
  frames?: readonly GameFrame[],
  map: MapOptions = MAP,
) {
  const rules = createRules({ client, mods });
  const beatmap = makeMap(map, rules.mods);
  const played = frames ?? framesFromInputs(generateAutoInputs(beatmap));
  const game = createGame(beatmap, { rules, cursor: played[0]?.position ?? { x: 100, y: 100 } });
  const { events } = recordPlay(game, framesWithUpdates(played, game.rules.updates));
  return { game, events, snapshots: scoreSnapshots(events, beatmap, client, rules.mods) };
}

const NONE = {
  great: 0,
  ok: 0,
  meh: 0,
  miss: 0,
  largeTickHit: 0,
  largeTickMiss: 0,
  smallTickHit: 0,
  smallTickMiss: 0,
  sliderTailHit: 0,
};

describe('scoreSnapshots', () => {
  it("counts a stable replay as lazer's Classic: head and tick large ticks, the tail a small tick", () => {
    const { game, snapshots } = play('stable', applied('CL'));
    expect(snapshots).toHaveLength(2);
    expect(snapshots[0]).toMatchObject({
      objects: 1,
      maxCombo: 3,
      statistics: { ...NONE, great: 1, largeTickHit: 2, smallTickHit: 1 },
    });
    expect(snapshots[1]).toMatchObject({
      objects: 2,
      maxCombo: 4,
      statistics: { ...NONE, great: 2, largeTickHit: 2, smallTickHit: 1 },
    });
    // The ScoreV1 total so far: at the end, the engine's score.
    expect(snapshots[0]!.legacyTotalScore).toBeGreaterThan(0);
    expect(snapshots[1]!.legacyTotalScore).toBe(game.score);
    expect(snapshots.map((snapshot) => snapshot.time)).toEqual([
      expect.any(Number),
      expect.any(Number),
    ]);
    expect(snapshots[0]!.time).toBeLessThan(snapshots[1]!.time);
  });

  it('gives no ScoreV1 total to a stable ScoreV2 play, and keeps the tails as small ticks', () => {
    const { snapshots } = play('stable', applied('CL', 'SV2'));
    expect(snapshots[1]).not.toHaveProperty('legacyTotalScore');
    expect(snapshots[1]!.statistics).toEqual({
      ...NONE,
      great: 2,
      largeTickHit: 2,
      smallTickHit: 1,
    });
  });

  it("keeps stable's tails for a play by stable's rules without Classic (Auto)", () => {
    const { snapshots } = play('stable', []);
    expect(snapshots[1]).not.toHaveProperty('legacyTotalScore');
    expect(snapshots[1]!.statistics).toEqual({
      ...NONE,
      great: 2,
      largeTickHit: 2,
      sliderTailHit: 1,
    });
  });

  it('counts a lazer play as lazer judged it: the head a 300, the tail a tail hit', () => {
    const { snapshots } = play('lazer', []);
    expect(snapshots[1]).toEqual({
      time: snapshots[1]!.time,
      objects: 2,
      maxCombo: 4,
      statistics: { ...NONE, great: 2, largeTickHit: 1, sliderTailHit: 1 },
    });
  });

  it("counts lazer's Classic as it judges the slider: the slider a 300, head and tail ticks", () => {
    const { snapshots } = play('lazer', applied('CL'));
    expect(snapshots[1]!.statistics).toEqual({
      ...NONE,
      great: 2,
      largeTickHit: 2,
      smallTickHit: 1,
    });
    expect(snapshots[1]).not.toHaveProperty('legacyTotalScore');
  });

  // The head is clicked and the slider let go at once: the tick and the tail are missed; the
  // circle is never clicked. Frames every 16 ms, as a replay has them.
  const BREAK = [
    frame(1000, ['left']),
    frame(1050),
    ...Array.from({ length: 150 }, (_, i) => frame(1100 + i * 16, [], 0, 0)),
  ];

  it('counts a slider break and a miss (stable)', () => {
    const { snapshots } = play('stable', applied('CL'), BREAK);
    expect(snapshots).toHaveLength(2);
    // One point of three hit: a 50.
    expect(snapshots[0]).toMatchObject({
      objects: 1,
      maxCombo: 1,
      statistics: { ...NONE, meh: 1, largeTickHit: 1, largeTickMiss: 1, smallTickMiss: 1 },
    });
    expect(snapshots[1]!.statistics).toEqual({
      ...NONE,
      meh: 1,
      miss: 1,
      largeTickHit: 1,
      largeTickMiss: 1,
      smallTickMiss: 1,
    });
    expect(snapshots[1]!.maxCombo).toBe(1);
  });

  it('counts a slider break and a miss (lazer): a missed tail is not counted', () => {
    const { snapshots } = play('lazer', [], BREAK);
    expect(snapshots[1]!.statistics).toEqual({
      ...NONE,
      great: 1,
      miss: 1,
      largeTickMiss: 1,
    });
  });

  // A slider that goes back once: a tick on each way (at 500 ms from each end) and a repeat.
  const REPEAT: MapOptions = { hitObjects: ['100,100,1000,2,0,L|300:100,2,200'] };

  it('counts a repeat as a large tick, as both clients do', () => {
    const stable = play('stable', applied('CL'), undefined, REPEAT).snapshots;
    expect(stable).toHaveLength(1);
    expect(stable[0]).toMatchObject({
      objects: 1,
      maxCombo: 5,
      statistics: { ...NONE, great: 1, largeTickHit: 4, smallTickHit: 1 },
    });
    const lazer = play('lazer', [], undefined, REPEAT).snapshots;
    expect(lazer[0]!.statistics).toEqual({
      ...NONE,
      great: 1,
      largeTickHit: 3,
      sliderTailHit: 1,
    });
  });

  it("adds a spinner's spins to the ScoreV1 total", () => {
    const { game, snapshots } = play('stable', applied('CL'), undefined, {
      hitObjects: ['256,192,1000,12,0,4000'],
    });
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]!.statistics).toEqual({ ...NONE, great: 1 });
    // A 300 alone is worth 300; the rotations bring the rest.
    expect(game.score).toBeGreaterThan(300);
    expect(snapshots[0]!.legacyTotalScore).toBe(game.score);
  });

  // Three sliders like the first of MAP, one after the other.
  const SLIDERS: MapOptions = {
    hitObjects: [
      '100,100,1000,2,0,L|300:100,1,200',
      '100,300,2500,2,0,L|300:300,1,200',
      '100,100,4000,2,0,L|300:100,1,200',
    ],
  };

  it('carries the combo from slider to slider', () => {
    const stable = play('stable', applied('CL'), undefined, SLIDERS).snapshots;
    expect(stable.map((snapshot) => snapshot.maxCombo)).toEqual([3, 6, 9]);
    expect(stable.map((snapshot) => snapshot.objects)).toEqual([1, 2, 3]);
    const lazer = play('lazer', [], undefined, SLIDERS).snapshots;
    expect(lazer.map((snapshot) => snapshot.maxCombo)).toEqual([3, 6, 9]);
  });

  it('keeps the highest combo after a break, not the current one', () => {
    // The first slider is held to its end, then nothing more is touched.
    const held = [
      ...Array.from({ length: 50 }, (_, i) => {
        const time = 1000 + i * 16;
        return frame(time, ['left'], 100 + Math.min(200, (time - 1000) * 0.28), 100);
      }),
      ...Array.from({ length: 250 }, (_, i) => frame(1800 + i * 16, [], 0, 0)),
    ];
    const snapshots = play('stable', applied('CL'), held, SLIDERS).snapshots;
    expect(snapshots.map((snapshot) => snapshot.maxCombo)).toEqual([3, 3, 3]);
    expect(snapshots[2]!.statistics.miss).toBe(2);
  });

  it("goes on through stable's fail animation: the misses of a failed play's header", () => {
    // Ten circles 10 ms apart, never clicked: the play fails partway, and the circles that
    // come due during the fail animation are missed too.
    const TEN: MapOptions = {
      hitObjects: Array.from({ length: 10 }, (_, i) => `100,100,${1000 + i * 10},1,0`),
    };
    const idle = Array.from({ length: 200 }, (_, i) => frame(i * 16, [], 0, 0));
    const { game, events, snapshots } = play('stable', applied('CL'), idle, TEN);
    expect(game.failed).toBe(true);
    const failed = events.find((event) => event.type === 'failed')!;
    expect(snapshots).toHaveLength(10);
    expect(snapshots.some((snapshot) => snapshot.time > failed.time)).toBe(true);
    expect(snapshots[9]!.statistics).toEqual({ ...NONE, miss: game.counts.countMiss });
    expect(game.counts.countMiss).toBe(10);
  });

  it('has no snapshot before anything is judged', () => {
    const rules = createRules({ client: 'stable', mods: [] });
    expect(scoreSnapshots([], makeMap(MAP), 'stable', rules.mods)).toEqual([]);
  });
});
