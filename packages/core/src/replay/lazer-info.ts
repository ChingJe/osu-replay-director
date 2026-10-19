/**
 * Lazer's extra score information in a replay: JSON with the score's online
 * id, mods with settings, statistics and client version. Follows osu!lazer's
 * `LegacyReplaySoloScoreInfo` (MIT licence, Copyright (c) ppy Pty Ltd
 * <contact@ppy.sh>). Unknown keys are ignored, as the format gains fields.
 */

import { modsFromApiMods } from './legacy-mods.ts';
import { ReplayParseError } from './reader.ts';
import { LAZER_HIT_RESULTS } from './types.ts';
import type { LazerHitResult, LazerScoreInfo, LazerStatistics } from './types.ts';

const KNOWN_RESULTS: ReadonlySet<string> = new Set(LAZER_HIT_RESULTS);

function statisticsOf(value: unknown): LazerStatistics {
  const statistics: Partial<Record<LazerHitResult, number>> = {};
  if (typeof value !== 'object' || value === null) return statistics;
  for (const [key, count] of Object.entries(value)) {
    if (KNOWN_RESULTS.has(key) && typeof count === 'number' && Number.isInteger(count)) {
      statistics[key as LazerHitResult] = count;
    }
  }
  return statistics;
}

function integerOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null;
}

/** Lazer's score information from its JSON text. */
export function parseLazerScoreInfo(json: string): LazerScoreInfo {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch (error) {
    throw new ReplayParseError('corruptScoreInfo', 'The score information is not valid JSON.', {
      cause: error,
    });
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new ReplayParseError('corruptScoreInfo', 'The score information is not a JSON object.');
  }
  const fields = data as Record<string, unknown>;
  const onlineId = integerOrNull(fields.online_id);
  const userId = integerOrNull(fields.user_id);
  return {
    onlineId: onlineId !== null && onlineId > 0 ? onlineId : null,
    mods: modsFromApiMods(fields.mods),
    statistics: statisticsOf(fields.statistics),
    maximumStatistics: statisticsOf(fields.maximum_statistics),
    clientVersion: typeof fields.client_version === 'string' ? fields.client_version : '',
    rank: typeof fields.rank === 'string' ? fields.rank : null,
    // Lazer treats ids up to 1 as "no user".
    userId: userId !== null && userId > 1 ? userId : null,
    totalScoreWithoutMods: integerOrNull(fields.total_score_without_mods),
    pauses: Array.isArray(fields.pauses)
      ? fields.pauses.filter((time): time is number => typeof time === 'number')
      : [],
  };
}
