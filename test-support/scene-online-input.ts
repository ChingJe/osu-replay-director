/**
 * The online input of the sample play for the tests of the scene's online data: the leaderboard
 * the card ranks the play among is given by its parts, changed by what a test overrides.
 */
import type { LeaderboardSource, OsuScore } from '../packages/core/src/index.ts';
import type { SceneOnlineInput } from '../packages/core/src/scenes/scene-online.ts';
import { SAMPLE_USER, sampleScore, sampleSceneData } from './scene-data.ts';

/** The website's beatmap of the sample play. */
export const ONLINE_BEATMAP = sampleSceneData({ online: true, failed: false }).beatmap.online!;

/**
 * What a test changes of the online input: the board the card ranks the play among is given by its
 * parts, as the tests of the place on the leaderboard were written.
 */
export interface OnlineChange extends Partial<Omit<SceneOnlineInput, 'board'>> {
  leaderboard?: readonly OsuScore[] | null;
  leaderboardLimits?: readonly OsuScore[];
  leaderboardOrder?: LeaderboardSource['order'];
  leaderboardSize?: LeaderboardSource['size'];
  leaderboardFilter?: string;
  leaderboardKnownFrom?: number;
}

/** The online input of the sample play, changed by `overrides`. */
export function onlineInput(overrides: OnlineChange = {}): SceneOnlineInput {
  const {
    leaderboard = [
      sampleScore(571.2, { userId: 77, username: 'tidepool', beatmapId: 9001 }),
      sampleScore(560, { userId: 78, username: 'harbour', beatmapId: 9001 }),
    ],
    leaderboardLimits = [],
    leaderboardOrder = 'score',
    leaderboardSize,
    leaderboardFilter,
    leaderboardKnownFrom,
    ...rest
  } = overrides;
  const board: LeaderboardSource | null =
    leaderboard === null
      ? null
      : {
          scores: [...leaderboard],
          limits: [...leaderboardLimits],
          order: leaderboardOrder,
          ...(leaderboardSize === undefined ? {} : { size: leaderboardSize }),
          ...(leaderboardKnownFrom === undefined ? {} : { knownFrom: leaderboardKnownFrom }),
          ...(leaderboardFilter === undefined ? {} : { filter: leaderboardFilter }),
        };
  return {
    player: SAMPLE_USER,
    board,
    topPlays: [642, 611, 598, 571].map((pp, i) => sampleScore(pp, { beatmapId: 8000 + i })),
    beatmap: ONLINE_BEATMAP,
    pp: 584.3,
    // Above the leaderboard's scores unless a test says otherwise.
    score: 1_000_000,
    failed: false,
    // The mods the sample scores have.
    mods: ['HD', 'DT'],
    client: 'lazer',
    ...rest,
  };
}
