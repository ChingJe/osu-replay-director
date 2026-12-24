import type { ApiErrorCode, OsuApiAnswer } from '@ord/core';

/**
 * An answer of the website as the application's API client gives it: had at `fetchedAt`, and
 * `expired` saying why there is no newer one.
 */
export function websiteAnswer<T>(
  value: T,
  fetchedAt = Date.now(),
  expired: ApiErrorCode | null = null,
): OsuApiAnswer<T> {
  return { value, fetchedAt, expired };
}

const READS: ReadonlySet<string> = new Set([
  'osuApi.beatmap',
  'osuApi.leaderboard',
  'osuApi.user',
  'osuApi.userBest',
]);

/**
 * What the application answers on `channel` when the value of it is `value`: that of a channel
 * that reads the website as an answer had now, unless it is an answer already.
 */
export function replyOn(channel: string, value: unknown): unknown {
  if (!READS.has(channel)) return value;
  const answered = typeof value === 'object' && value !== null && 'expired' in value;
  return answered ? value : websiteAnswer(value);
}
