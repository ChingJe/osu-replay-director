/**
 * A leaderboard of three website scores, a play's sources placed among them by pp or score, and a
 * record of the play: the data the tests of the live row's places and moments read.
 */
import type { OsuScore } from '../src/api-osu.ts';
import type { PlayRecord } from '../src/hud/play-record.ts';
import { DEFAULT_BOARD_QUERY } from '../src/widgets/board-query.ts';
import type { LeaderboardSource, WidgetSources } from '../src/widgets/widget-data.ts';

/** The board every test of the live row asks for: the default one. */
export const QUERY = DEFAULT_BOARD_QUERY;

/** What a test changes of the sources; `leaderboard` is the one board every query is answered with. */
type SourcesChange = Partial<Omit<WidgetSources, 'boards'>> & {
  leaderboard?: LeaderboardSource | null;
};

export function score(name: string, pp: number, total: number): OsuScore {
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

export const SCORES = [
  score('Alpha', 100, 900_000),
  score('Bravo', 130, 800_000),
  score('Charlie', 60, 700_000),
];

export function sources(change: SourcesChange = {}): WidgetSources {
  const { leaderboard = { scores: SCORES, order: 'pp' as const }, ...rest } = change;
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
    boards: () => leaderboard,
    player: null,
    playerName: 'Player',
    avatars: [],
    markedFailTime: null,
    sliderBreakTimes: [],
    ...rest,
  };
}

export const RECORD = {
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
  counts: [
    { time: 1500, counts: { count300: 1, count100: 0, count50: 0, countMiss: 0 } },
    { time: 2500, counts: { count300: 1, count100: 0, count50: 0, countMiss: 2 } },
  ],
  accuracy: [{ time: 2000, value: 0.9 }],
  initialAccuracy: 1,
  health: [{ time: 2500, value: 0.5 }],
  initialHealth: 1,
  client: 'lazer',
} as unknown as PlayRecord;
