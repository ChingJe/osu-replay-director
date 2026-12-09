/**
 * How long the osu! API's answers that change as people play (leaderboards, player profiles,
 * best scores) are kept before they are asked for again. It is a setting of this computer
 * (`SettingsChannels`, the machine half): the web page edits it and the server's cache reads it
 * from the same stored key. Beatmaps, scores and pictures rarely change and keep their own times.
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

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
