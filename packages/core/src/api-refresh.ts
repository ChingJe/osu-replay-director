/**
 * How long an answer of the osu! API stays current, for the server's cache and for the page. For
 * what changes as people play it is a setting of this computer; the rest keep their own times.
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** The kinds of answers. */
export type ApiAnswerKind = 'beatmap' | 'leaderboard' | 'user' | 'userBest' | 'picture' | 'score';

/** The kinds whose lifetime is the user's setting. */
type SettingKind = 'leaderboard' | 'user' | 'userBest';

/**
 * How long each other kind stays current, ms. A beatmap that is ranked, loved or approved is kept
 * 30 days. A picture's address changes whenever the player changes their picture (the website adds
 * its date), so what was downloaded from one address stays right; it is kept 30 days too.
 */
const LIFETIMES_MS: Readonly<Record<Exclude<ApiAnswerKind, SettingKind>, number>> = Object.freeze({
  beatmap: 7 * DAY_MS,
  picture: 30 * DAY_MS,
  score: DAY_MS,
});

/** Beatmap states whose difficulties no longer change. */
const SETTLED_STATES: ReadonlySet<unknown> = new Set(['ranked', 'loved', 'approved']);
const SETTLED_BEATMAP_LIFETIME_MS = 30 * DAY_MS;
/**
 * An address the image host had no picture at: asked again a day later, since a player's new
 * picture may not be there yet when the website first names it.
 */
const MISSING_PICTURE_LIFETIME_MS = DAY_MS;

function lifetimeMs(kind: ApiAnswerKind, value: unknown, refreshMs: number): number {
  if (kind === 'leaderboard' || kind === 'user' || kind === 'userBest') return refreshMs;
  if (kind === 'picture' && value === null) return MISSING_PICTURE_LIFETIME_MS;
  const status = (value as { status?: unknown } | null | undefined)?.status;
  if (kind === 'beatmap' && SETTLED_STATES.has(status)) return SETTLED_BEATMAP_LIFETIME_MS;
  return LIFETIMES_MS[kind];
}

/**
 * Whether the answer `value`, had at `fetchedAt`, is still current at `now` (both ms since 1970);
 * `refreshMs` is the user's choice. One dated later than `now` is not: the clock was moved back.
 */
export function isAnswerCurrent(
  kind: ApiAnswerKind,
  value: unknown,
  fetchedAt: number,
  now: number,
  refreshMs: number,
): boolean {
  const age = now - fetchedAt;
  return age >= 0 && age < lifetimeMs(kind, value, refreshMs);
}

/** The key of the settings of this computer that holds the choice; absent means the default. */
export const API_REFRESH_SETTING = 'apiRefreshMs';

/** The choices, shortest first. The shortest is the floor that keeps the request limit safe. */
export const API_REFRESH_CHOICES_MS: readonly number[] = Object.freeze([
  15 * MINUTE_MS,
  HOUR_MS,
  6 * HOUR_MS,
  24 * HOUR_MS,
  7 * 24 * HOUR_MS,
]);

/** What the lifetime is when nothing is stored: the time these answers always had. */
export const DEFAULT_API_REFRESH_MS = HOUR_MS;

/** The stored `value` when it is one of the choices; otherwise the default. */
export function parseApiRefreshMs(value: unknown): number {
  return typeof value === 'number' && API_REFRESH_CHOICES_MS.includes(value)
    ? value
    : DEFAULT_API_REFRESH_MS;
}
