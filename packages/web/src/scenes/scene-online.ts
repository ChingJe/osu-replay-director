/**
 * The online part of a play's scene data (`SceneData.online`) from what the website gave: where
 * the play would place on the beatmap's leaderboard, the player's best scores with the place
 * this play takes among them, and the player's total pp before and with it.
 *
 * The place on the leaderboard is the place the leaderboard element gives the play's row at the
 * end of the play: the same board (its order, its size and its mods filter) and the same rule, so
 * that the card and the video never name two places. When the board is filtered the data says
 * which filter, for the place is then one among those scores only. The website keeps one
 * score per player and beatmap, gives pp only on ranked and approved beatmaps, and weights a
 * player's best scores by 0.95^n (the best counting fully). A failed play gets no pp
 * and changes nothing. What is not known (the best scores, the website's beatmap) is never taken
 * for empty: the best scores and the total pp are then left unknown rather than guessed.
 */

import { TOP_PLAYS_SIZE, livePlace, livePlaceKnown, scoreValue } from '@ord/core';
import type {
  LeaderboardSource,
  OsuBeatmap,
  OsuScore,
  OsuUser,
  RulesClient,
  SceneData,
} from '@ord/core';
/** The weight of each further best score. */
const WEIGHT = 0.95;
/**
 * How close (in pp) the player's score on the beatmap must be to this play for it to be taken
 * for this very play, already uploaded: the website's pp and the calculator's differ in the
 * decimals.
 */
const UPLOADED_PP_TOLERANCE = 0.5;

export interface SceneOnlineInput {
  /** The player's profile; null without the API, for Auto, or when not found. */
  player: OsuUser | null;
  /** The beatmap's leaderboard, best first; null without the API or when it has none. */
  leaderboard: readonly OsuScore[] | null;
  /**
   * The lowest score of every request behind `leaderboard` that came back full (see
   * `LeaderboardSource.limits`): empty when the whole leaderboard was listed. What a job kept is
   * read as it was asked, whatever number of scores the application asks for now.
   */
  leaderboardLimits: readonly OsuScore[];
  /** How the leaderboard element ranks (`LeaderboardSource.order`); by score when not given. */
  leaderboardOrder?: LeaderboardSource['order'];
  /** How many of the scores the element lists (`LeaderboardSource.size`). */
  leaderboardSize?: LeaderboardSource['size'];
  /** The mods the element filters by (`LeaderboardSource.filter`): empty or absent for none. */
  leaderboardFilter?: string;
  /** The player's best scores, best first; null when not known (an empty list: none). */
  topPlays: readonly OsuScore[] | null;
  /** The website's beatmap (its id and rank status); null when not known. */
  beatmap: OsuBeatmap | null;
  /** The play's pp; null when not known. */
  pp: number | null;
  /**
   * The play's score at its end, in its client's own total (see the leaderboard widget's `score`
   * order); null when not known, and then the place on the leaderboard is not either.
   */
  score: number | null;
  failed: boolean;
  /** The play's mods, as acronyms. */
  mods: readonly string[];
  /** The client the play was set in. */
  client: RulesClient;
}

/** Whether the website's score has the mods `acronyms` (Classic left out: the clients differ in it). */
function sameMods(score: OsuScore, acronyms: readonly string[]): boolean {
  const own = new Set(score.mods.map((mod) => mod.acronym).filter((acronym) => acronym !== 'CL'));
  const play = new Set(acronyms.filter((acronym) => acronym !== 'CL'));
  return own.size === play.size && [...own].every((acronym) => play.has(acronym));
}

/** Whether the score was set in the play's client: a stable score has a legacy id, a lazer one has none. */
function sameClient(score: OsuScore, client: RulesClient): boolean {
  return (score.legacyScoreId !== null) === (client === 'stable');
}

/** The weighted sum of best scores, best first, as the website counts them. */
export function weightedPp(scores: readonly OsuScore[]): number {
  let total = 0;
  let weight = 1;
  for (const score of scores.slice(0, TOP_PLAYS_SIZE)) {
    total += (score.pp ?? 0) * weight;
    weight *= WEIGHT;
  }
  return total;
}

/**
 * The place the play takes on the leaderboard as the leaderboard element places its row at the
 * end of the play: 1-based among the board's rows, which are ranked in the board's order (a
 * stable play against stable's totals, a lazer play against the standardised ones) and, as in the
 * element, include the player's own earlier score; a tie does not overtake. Not known (null):
 * for a failed play or one without a score, without a player (Auto, or no layout preset) or a
 * leaderboard, when the leaderboard has scores but none with a total for the play's client, and
 * below a leaderboard that came back full (unseen scores may rank above).
 */
function placeOnLeaderboard(input: SceneOnlineInput): number | null {
  if (input.failed || input.score === null || !input.leaderboard || input.player === null) {
    return null;
  }
  const stablePlay = input.client === 'stable';
  const order = input.leaderboardOrder ?? 'score';
  const source: LeaderboardSource = {
    scores: [...input.leaderboard],
    limits: [...input.leaderboardLimits],
    order,
    ...(input.leaderboardSize === undefined ? {} : { size: input.leaderboardSize }),
  };
  if (
    source.scores.length > 0 &&
    source.scores.every((score) => scoreValue(score, order, stablePlay) === null)
  ) {
    return null;
  }
  const sources = { client: input.client };
  // As the element: the play's pp (0 before it has any) or its score, by the board's order.
  const value = order === 'pp' ? (input.pp ?? 0) : input.score;
  if (!livePlaceKnown(source, sources, value)) return null;
  return livePlace(source, sources, value) + 1;
}

/** Whether the website gives pp for plays of `beatmap`. */
function givesPp(beatmap: OsuBeatmap): boolean {
  return beatmap.status === 'ranked' || beatmap.status === 'approved';
}

/**
 * The online data of a play; null when the website gave nothing (no API). `topPlays` is empty
 * when the best scores are not known; `topPlayIndex` and `totalPpAfter` are null when the play
 * does not count among them or that cannot be told.
 */
export function sceneOnline(input: SceneOnlineInput): SceneData['online'] {
  if (input.player === null && input.leaderboard === null) return null;
  const place = placeOnLeaderboard(input);
  const leaderboardFilter =
    input.leaderboardFilter === undefined || input.leaderboardFilter === ''
      ? null
      : input.leaderboardFilter;
  const before = input.topPlays ?? [];
  const totalPpBefore = input.player?.pp ?? null;
  const { beatmap } = input;
  // A score of the same beatmap is replaced when this play is better, else this play does not
  // count. A score of the same pp is this play itself, already on the website: it is replaced
  // by the lit row at the same place, and the total pp does not change.
  const same = beatmap === null ? -1 : before.findIndex((s) => s.beatmapId === beatmap.beatmapId);
  const existing = same < 0 ? null : (before[same] ?? null);
  const uploaded =
    existing !== null &&
    input.pp !== null &&
    existing.pp !== null &&
    Math.abs(existing.pp - input.pp) < UPLOADED_PP_TOLERANCE &&
    sameMods(existing, input.mods) &&
    sameClient(existing, input.client);
  const counts =
    !input.failed &&
    input.pp !== null &&
    input.player !== null &&
    input.topPlays !== null &&
    beatmap !== null &&
    givesPp(beatmap) &&
    (same < 0 || uploaded || (before[same]?.pp ?? 0) < input.pp);
  if (!counts || input.pp === null) {
    return {
      leaderboardRank: place,
      leaderboardFilter,
      previousFirst: null,
      topPlays: [...before],
      topPlayIndex: null,
      topPlayIsNew: false,
      totalPpBefore,
      totalPpAfter: null,
    };
  }
  const pp = input.pp;
  const topPlays = before.filter((_, i) => i !== same);
  const found = topPlays.findIndex((score) => (score.pp ?? 0) < pp);
  const index = uploaded ? same : found < 0 ? topPlays.length : found;
  const fits = index < TOP_PLAYS_SIZE;
  let totalPpAfter: number | null = null;
  if (uploaded) {
    totalPpAfter = totalPpBefore;
  } else if (fits && totalPpBefore !== null) {
    const weightAt = (i: number): number => WEIGHT ** i;
    const after =
      weightedPp(topPlays.slice(0, index)) +
      pp * weightAt(index) +
      weightedPp(topPlays.slice(index, TOP_PLAYS_SIZE - 1)) * weightAt(index + 1);
    totalPpAfter = totalPpBefore - weightedPp(before) + after;
  }
  return {
    leaderboardRank: place,
    leaderboardFilter,
    previousFirst: null,
    topPlays,
    topPlayIndex: fits ? index : null,
    // A play already on the website is new only if it is the newest of the player's best scores.
    topPlayIsNew:
      fits && (!uploaded || existing.endedAt >= Math.max(...before.map((score) => score.endedAt))),
    totalPpBefore,
    totalPpAfter,
  };
}
