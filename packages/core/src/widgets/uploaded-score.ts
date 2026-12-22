/**
 * Whether a score of the website is the play being shown, uploaded: the same mods and client with
 * the same pp (or, where there is no pp to compare, the same total score), and for a ranking of
 * the player's scores the same player. Such a score is the play itself, so a ranking that lists it
 * must not count the play twice. One rule for every place that asks (the leaderboard element, the
 * results card, the best scores), so that they agree.
 */

import type { OsuScore } from '../api-osu.ts';
import type { RulesClient } from '../types.ts';
import type { LeaderboardOrder } from './widget-data.ts';
import { scoreValue } from './leaderboard.ts';

/**
 * How close (in pp) a score on the website must be to the play for it to be taken for the play
 * itself: the website's pp and the calculator's differ in the decimals, and by more on a play
 * with more pp (a different calculator version moves a 1,000 pp play by a few pp, a 100 pp play by
 * a fraction), so the limit is a share of the play's pp, never below half a pp.
 */
function ppTolerance(pp: number): number {
  return Math.max(0.5, pp * 0.002);
}

/** What identifies the play besides its player. */
export interface PlayFacts {
  /** The play's pp; null when it has none (it failed, a map that gives none, the calculation did not run). */
  readonly pp: number | null;
  /** The play's total score in its client's own units (see `scoreValue`); null when not known. */
  readonly score: number | null;
  /** The play's mods, as acronyms. */
  readonly mods: readonly string[];
  readonly client: RulesClient;
}

/** The play's facts and its player. */
export interface PlayIdentity extends PlayFacts {
  /** The player's id; null without one (Auto, or no profile): no score is theirs. */
  readonly userId: number | null;
}

function sameMods(score: OsuScore, acronyms: readonly string[]): boolean {
  const own = new Set(score.mods.map((mod) => mod.acronym).filter((acronym) => acronym !== 'CL'));
  const play = new Set(acronyms.filter((acronym) => acronym !== 'CL'));
  return own.size === play.size && [...own].every((acronym) => play.has(acronym));
}

/** A stable score has a legacy id, a lazer one has none. */
function sameClient(score: OsuScore, client: RulesClient): boolean {
  return (score.legacyScoreId !== null) === (client === 'stable');
}

/**
 * Whether `score` (of the play's player) is `play`: the same mods and client, and the same pp
 * within {@link ppTolerance}; where either has no pp, the same total score. Without either
 * figure it cannot be told: no.
 */
export function isSamePlay(score: OsuScore, play: Readonly<PlayFacts>): boolean {
  if (!sameMods(score, play.mods) || !sameClient(score, play.client)) return false;
  if (play.pp !== null && score.pp !== null) {
    return Math.abs(score.pp - play.pp) < ppTolerance(play.pp);
  }
  return hasSameTotal(score, play);
}

/**
 * Whether `score` has the mods, the client and the total score of `play`: the play itself even
 * where the website's pp is further from the calculator's than {@link isSamePlay} allows.
 */
export function hasSameTotal(score: OsuScore, play: Readonly<PlayFacts>): boolean {
  if (!sameMods(score, play.mods) || !sameClient(score, play.client)) return false;
  const total = scoreValue(score, 'score', play.client === 'stable');
  return play.score !== null && total !== null && total === play.score;
}

/**
 * The value, in the board's `order`, from which the play that is `score` ranks: the score's own
 * value, less what a play of that score may differ by in pp. Null where the board's units hold no
 * value for it. Used to know the place of the play when its score was the last one the board
 * listed and was taken off it.
 */
export function uploadedValueFloor(
  score: OsuScore,
  play: Readonly<PlayFacts>,
  order: LeaderboardOrder,
): number | null {
  if (order === 'pp') return score.pp === null ? null : score.pp - ppTolerance(play.pp ?? score.pp);
  return scoreValue(score, 'score', play.client === 'stable');
}

/** Whether `score` is `play` itself, uploaded: set by the play's player and {@link isSamePlay}. */
export function isUploadedScore(score: OsuScore, play: Readonly<PlayIdentity>): boolean {
  return play.userId !== null && score.user.userId === play.userId && isSamePlay(score, play);
}
