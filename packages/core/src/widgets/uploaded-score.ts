/**
 * Whether a score of the website is the play being shown, uploaded: the same player, mods and
 * client with the same pp. Such a score is the play itself, so a ranking that lists it must not
 * count the play twice. One rule for every place that asks (the leaderboard element, the
 * results card, the best scores), so that they agree.
 */

import type { OsuScore } from '../api-osu.ts';
import type { RulesClient } from '../types.ts';

/**
 * How close (in pp) a score on the website must be to the play for it to be taken for the play
 * itself: the website's pp and the calculator's differ in the decimals.
 */
export const UPLOADED_PP_TOLERANCE = 0.5;

/** What identifies the play: its player, pp, mods and client. */
export interface PlayIdentity {
  /** The player's id; null without one (Auto, or no profile): no score is theirs. */
  readonly userId: number | null;
  /** The play's pp; null when it has none (it failed, or the calculation did not run). */
  readonly pp: number | null;
  /** The play's mods, as acronyms. */
  readonly mods: readonly string[];
  readonly client: RulesClient;
}

/** Whether the website's score has the mods `acronyms` (Classic left out: the clients differ in it). */
export function sameMods(score: OsuScore, acronyms: readonly string[]): boolean {
  const own = new Set(score.mods.map((mod) => mod.acronym).filter((acronym) => acronym !== 'CL'));
  const play = new Set(acronyms.filter((acronym) => acronym !== 'CL'));
  return own.size === play.size && [...own].every((acronym) => play.has(acronym));
}

/** Whether the score was set in the play's client: a stable score has a legacy id, a lazer one has none. */
export function sameClient(score: OsuScore, client: RulesClient): boolean {
  return (score.legacyScoreId !== null) === (client === 'stable');
}

/** Whether `score` is `play` itself, uploaded. Without a pp on either side it cannot be told: no. */
export function isUploadedScore(score: OsuScore, play: Readonly<PlayIdentity>): boolean {
  return (
    play.userId !== null &&
    score.user.userId === play.userId &&
    play.pp !== null &&
    score.pp !== null &&
    Math.abs(score.pp - play.pp) < UPLOADED_PP_TOLERANCE &&
    sameMods(score, play.mods) &&
    sameClient(score, play.client)
  );
}
