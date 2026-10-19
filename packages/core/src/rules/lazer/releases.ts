/**
 * Lazer's rules changed with some releases, without a change of the replay
 * format. A replay is judged by the rules of the release that recorded it,
 * as far as the replay tells.
 */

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
 * on a release's day may be counted on the wrong side of it. Null when the
 * replay tells neither (or its date is implausible): the current rules
 * apply then.
 */
export function lazerRelease(hints: ReleaseHints): number | null {
  const fromVersion =
    hints.clientVersion === undefined ? null : releaseOfClientVersion(hints.clientVersion);
  if (fromVersion !== null) return fromVersion;
  const { playedAt } = hints;
  if (playedAt === undefined || !Number.isFinite(playedAt)) return null;
  return playedAt >= EARLIEST_PLAUSIBLE_PLAY ? playedAt : null;
}
