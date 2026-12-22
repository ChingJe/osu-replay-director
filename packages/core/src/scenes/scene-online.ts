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

import { TOP_PLAYS_SIZE } from '../api-osu.ts';
import type { OsuBeatmap, OsuScore, OsuUser } from '../api-osu.ts';
import type { RulesClient } from '../types.ts';
import { scoreValue } from '../widgets/board-row-entries.ts';
import { livePlace, livePlaceKnown } from '../widgets/leaderboard.ts';
import { rankOfPlace } from '../widgets/leaderboard-rank.ts';
import { hasSameTotal, isSamePlay } from '../widgets/uploaded-score.ts';
import type { LeaderboardSource } from '../widgets/widget-data.ts';
import type { SceneData } from './scene-data.ts';
import { playGain } from './top-plays-shown.ts';

export interface SceneOnlineInput {
  /** The player's profile; null without the API, for Auto, or when not found. */
  player: OsuUser | null;
  /**
   * The leaderboard the card ranks the play among, as its own Data names it (its order, size and
   * mods filter): the same board the leaderboard element with those settings draws, so that the card
   * and the video never name two places. Null without the API or when the beatmap has none.
   */
  board: LeaderboardSource | null;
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

/**
 * The place the play takes on the leaderboard as the leaderboard element places its row at the
 * end of the play: 1-based among the board's rows, which are ranked in the board's order (a
 * stable play against stable's totals, a lazer play against the standardised ones) and, as in the
 * element, keep the player's own earlier scores except the play itself uploaded (taken off the
 * board when it was made, see `leaderboardSource`); a tie does not overtake. Not known (null):
 * for a failed play or one without a score, without a player (Auto, or no layout preset) or a
 * leaderboard, when the leaderboard has scores but none with a total for the play's client, and
 * below a leaderboard that came back full (unseen scores may rank above).
 */
function placeOnLeaderboard(
  input: Pick<SceneOnlineInput, 'player' | 'board' | 'pp' | 'score' | 'failed' | 'client'>,
): number | null {
  const { board } = input;
  if (input.failed || input.score === null || board === null || input.player === null) {
    return null;
  }
  const stablePlay = input.client === 'stable';
  const { order } = board;
  if (
    board.scores.length > 0 &&
    board.scores.every((score) => scoreValue(score, order, stablePlay) === null)
  ) {
    return null;
  }
  const sources = { client: input.client };
  // As the element: the play's pp (0 before it has any) or its score, by the board's order.
  const value = order === 'pp' ? (input.pp ?? 0) : input.score;
  return rankOfPlace(livePlace(board, sources, value), livePlaceKnown(board, sources, value));
}

/** The place of a play on the card's board, and the mods it is among. */
export function scenePlace(
  input: Parameters<typeof placeOnLeaderboard>[0],
): Pick<NonNullable<SceneData['online']>, 'leaderboardRank' | 'leaderboardFilter'> {
  const place = placeOnLeaderboard(input);
  const filter = input.board?.filter ?? '';
  // The filter says what a place is among, so it goes with a place only.
  return {
    leaderboardRank: place,
    leaderboardFilter: place === null || filter === '' ? null : filter,
  };
}

/** Whether the website gives pp for plays of `beatmap`. */
function givesPp(beatmap: OsuBeatmap): boolean {
  return beatmap.status === 'ranked' || beatmap.status === 'approved';
}

/**
 * The online data of a play; null when the website gave no player (no API, Auto, a player the
 * website does not have): everything it holds is about the player, so that without one there is
 * no place, no best scores and no total to tell. A leaderboard or a beatmap the website gave
 * does not make a player; the beatmap's own data is `SceneData.beatmap.online`. `topPlays` is
 * empty when the best scores are not known; `topPlayIndex` and `totalPpAfter` are null when the
 * play does not count among them or that cannot be told.
 */
export function sceneOnline(input: SceneOnlineInput): SceneData['online'] {
  if (input.player === null) return null;
  const { leaderboardRank, leaderboardFilter } = scenePlace(input);
  const before = input.topPlays ?? [];
  const totalPpBefore = input.player.pp ?? null;
  const { beatmap } = input;
  // A score of the same beatmap is replaced when this play is better, else this play does not
  // count. A score of the same pp is this play itself, already on the website: it is replaced
  // by the lit row at the same place, and the total pp does not change.
  const same = beatmap === null ? -1 : before.findIndex((s) => s.beatmapId === beatmap.beatmapId);
  const existing = same < 0 ? null : (before[same] ?? null);
  // The best scores are the player's own, so the player need not be compared.
  const uploaded = existing !== null && isSamePlay(existing, input);
  const isThisPlay = uploaded || (existing !== null && hasSameTotal(existing, input));
  const counts =
    !input.failed &&
    input.pp !== null &&
    input.topPlays !== null &&
    beatmap !== null &&
    givesPp(beatmap) &&
    (same < 0 || uploaded || (before[same]?.pp ?? 0) < input.pp);
  if (!counts || input.pp === null) {
    return {
      leaderboardRank,
      leaderboardFilter,
      previousFirst: null,
      topPlays: [...before],
      topPlayIndex: null,
      topPlayIsNew: false,
      totalPpBefore,
      totalPpAfter: null,
      ...(isThisPlay ? { ownRow: same } : {}),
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
    totalPpAfter =
      totalPpBefore +
      playGain(
        topPlays.map((score) => score.pp),
        index,
        pp,
        existing === null ? null : (existing.pp ?? 0),
      );
  }
  return {
    leaderboardRank,
    leaderboardFilter,
    previousFirst: null,
    topPlays,
    topPlayIndex: fits ? index : null,
    // A play already on the website is new only if it is the newest of the player's best scores.
    topPlayIsNew:
      fits && (!uploaded || existing.endedAt >= Math.max(...before.map((score) => score.endedAt))),
    totalPpBefore,
    totalPpAfter,
    // What a card needs to place this play again among best scores of its own. A play that is
    // already on the website counts by the website's pp, as the website ranks it, so that it
    // keeps its row when the list is edited; the local figure differs from it in the decimals.
    countsAs: uploaded
      ? { pp: existing.pp ?? pp, supersededPp: existing.pp ?? pp }
      : { pp, supersededPp: existing === null ? null : (existing.pp ?? 0) },
    ...(existing === null || isThisPlay ? {} : { replaced: { score: existing, at: same } }),
  };
}
