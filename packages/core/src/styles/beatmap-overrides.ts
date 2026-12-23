/** The website's values of the beatmap a clip shows in place of the data's: each clip's own, like its player values. */

import { fail, integer, object, oneOf } from '../field-checks.ts';

/** The website's beatmap states, in the order the inspector lists them. */
export const BEATMAP_STATUSES = [
  'ranked',
  'approved',
  'qualified',
  'loved',
  'pending',
  'wip',
  'graveyard',
] as const;
type BeatmapStatus = (typeof BEATMAP_STATUSES)[number];

/** The beatmap values of one clip that differ from the data; a field not present follows the data. */
export interface BeatmapOverrides {
  status?: BeatmapStatus;
  favourites?: number;
  playCount?: number;
  /** A calendar date (`YYYY-MM-DD`), the same in every time zone. */
  rankedDate?: string;
}

export const BEATMAP_FIELDS = ['status', 'favourites', 'playCount', 'rankedDate'] as const;
export type BeatmapField = (typeof BEATMAP_FIELDS)[number];

export const BEATMAP_LIMITS = Object.freeze({
  count: Object.freeze({ min: 0, max: 999_999_999 }),
  year: Object.freeze({ min: 2007, max: 2099 }),
});

function isRankedDate(value: unknown): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  const { min, max } = BEATMAP_LIMITS.year;
  const year = Number(value.slice(0, 4));
  return (
    year >= min &&
    year <= max &&
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

/** Throws `Invalid` at the first field that may not be stored; a set with no field is left out instead. */
export function checkBeatmapOverrides(value: unknown, path: string): void {
  const fields = object(value, path, [], BEATMAP_FIELDS);
  if (Object.keys(fields).length === 0) fail(path, 'left out when it has no field');
  const { count, year } = BEATMAP_LIMITS;
  if (fields.status !== undefined) oneOf(fields.status, `${path}.status`, BEATMAP_STATUSES);
  for (const field of ['favourites', 'playCount'] as const) {
    if (fields[field] !== undefined)
      integer(fields[field], `${path}.${field}`, count.min, count.max);
  }
  if (fields.rankedDate !== undefined && !isRankedDate(fields.rankedDate)) {
    fail(`${path}.rankedDate`, `a date YYYY-MM-DD from ${year.min} to ${year.max}`);
  }
}
