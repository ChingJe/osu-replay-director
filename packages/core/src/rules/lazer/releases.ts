/**
 * Lazer's rules changed with some releases, without a change of the replay
 * format. A replay is judged by the rules of the release that recorded it,
 * as far as the replay tells.
 */

/**
 * Release 2024.519.0 is the first to round the total score twice: it works
 * out the score without mods, rounded, then multiplies that by the mod
 * multiplier and rounds again (osu!lazer commit e0178802b8, "Populate
 * TotalScoreWithoutMods on scores set locally"). Earlier releases rounded
 * the score once, after the multiplier, which can differ by a point.
 */
export const RELEASE_2024_519 = Date.UTC(2024, 4, 19);

/**
 * Release 2025.530.0 is the first to record a replay frame at every
 * judgement (osu!lazer commit 9f91c2e25c, "Emit important replay frames on
 * every judgement"), at the judgement's time rounded to a whole
 * millisecond (`LegacyScoreEncoder`). Its replays have a frame wherever
 * the game judged a slider's point or end or missed a circle, so they are
 * judged at their recorded frames (see `RecordedFrameJudging`). Earlier
 * replays hold frames at the recording rate only, and the game judged
 * between them.
 */
export const RELEASE_2025_530 = Date.UTC(2025, 4, 30);

/**
 * Release 2025.710.0 changed two rules: lazer truncates its hit windows to
 * whole milliseconds as stable does (ppy/osu pull request 33882), where
 * earlier releases used the exact windows; and Strict Tracking judges the
 * tail as a tail that a miss turns into a large tick miss (pull request
 * 33752), where it was judged like a circle.
 */
export const RELEASE_2025_710 = Date.UTC(2025, 6, 10);

/**
 * Release 2026.620.0 is the first to score with the rebalanced mod
 * multipliers (ppy/osu pull request 37967). Its replays still carry score
 * version 30000016: the version that marks the change came later.
 */
export const RELEASE_2026_620 = Date.UTC(2026, 5, 20);

/**
 * Score version 30000016 was being written by 2024-06-27 (the earliest
 * replay with it in a sample of a few hundred, where 30000013 is seen up to
 * 2024-06-20): a replay with an earlier version was recorded before then.
 */
const SCORE_VERSION_16_BY = Date.UTC(2024, 5, 27);

/**
 * Score version 30000017 marks the rebalanced multipliers, but came months
 * after the release that brought them (see `RELEASE_2026_620`).
 */
export const REBALANCED_MULTIPLIERS_VERSION = 30000017;

/** Plays dated before this are taken as having no date (lazer writes 0001-01-01 for none). */
const EARLIEST_PLAUSIBLE_PLAY = Date.UTC(2018, 0, 1);

/** What a replay tells of the release that recorded it. */
export interface ReleaseHints {
  /** When it was played, in milliseconds since 1970-01-01 UTC (the `.osr` timestamp). */
  readonly playedAt?: number;
  /** The client version of lazer's score information, e.g. `2025.710.0-lazer-windows`. */
  readonly clientVersion?: string;
}

/** The day a lazer client version was released (its `year.monthday.n` name), or null. */
export function releaseOfClientVersion(version: string): number | null {
  const match = /^(\d{4})\.(\d{1,2})(\d{2})\.\d+/.exec(version);
  if (!match) return null;
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return Date.UTC(Number(match[1]), month - 1, day);
}

/**
 * When the release that recorded a play came out, as far as known: the
 * day its client version names, or else the time of the play, as the
 * latest the release can be. A play dated on or after a release's day is
 * taken as that release or a later one, although a player may have kept
 * an older one for a while; and the dates are compared as UTC, so a play
 * on a release's day may be counted on the wrong side of it. When the
 * replay tells neither (or its date is implausible), its score version
 * may still tell (see `releaseOfScoreVersion`). Null when nothing does:
 * the current rules apply then.
 */
export function lazerRelease(hints: ReleaseHints, scoreVersion?: number): number | null {
  const fromVersion =
    hints.clientVersion === undefined ? null : releaseOfClientVersion(hints.clientVersion);
  if (fromVersion !== null) return fromVersion;
  const { playedAt } = hints;
  if (playedAt !== undefined && Number.isFinite(playedAt) && playedAt >= EARLIEST_PLAUSIBLE_PLAY) {
    return playedAt;
  }
  return scoreVersion === undefined ? null : releaseOfScoreVersion(scoreVersion);
}

/**
 * The latest a release can be that wrote `scoreVersion` into a replay, or
 * null when the version tells nothing the current rules do not assume.
 * Versions before 30000016 were written before mid-2024, long before
 * release 2025.530.0; how long before is not known, so such a play is
 * taken as from 2024-06-27 (`SCORE_VERSION_16_BY`), after release
 * 2024.519.0 (whose rounding differs by a point at most). Version 30000016 was written from
 * mid-2024 until months after release 2026.620.0; such a play is taken as
 * from just before that release, which most of that time was, with the
 * judging at recorded frames of release 2025.530.0, the hit windows and
 * Strict Tracking tail of release 2025.710.0 and the first multipliers.
 * From 30000017 on, the release is 2026.620.0 or later: the current rules.
 */
export function releaseOfScoreVersion(scoreVersion: number): number | null {
  if (scoreVersion < 30000016) return SCORE_VERSION_16_BY;
  if (scoreVersion < REBALANCED_MULTIPLIERS_VERSION) return RELEASE_2026_620 - 1;
  return null;
}
