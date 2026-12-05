/**
 * What a person can type into the fields of a row of scores, and how the fields write a value, as
 * plain rules: a field takes back the text it shows, and the bare value too.
 */

import type { NumberKind } from '../../ui/player-numbers.ts';

/** No mods, as the lists of scores write it. */
export const NO_MODS_TEXT = 'NM';

/** Mods as typed: nothing is `none`, `nm`, `-` or a dash. */
const NO_MODS = /^(none|nm|-|—)$/i;
/** Acronyms of two letters or digits each, written together (`HDDT`). */
const MODS_TEXT = /^(?:[A-Za-z0-9]{2}){1,8}$/;

/** The mods a text writes (upper case; '' for none); undefined when it is not mods. */
export function parseMods(raw: string): string | undefined {
  if (NO_MODS.test(raw)) return '';
  return MODS_TEXT.test(raw) ? raw.toUpperCase() : undefined;
}

/** `1412` as `1,412`: a comma between the thousands of a whole number. */
function grouped(value: number): string {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * The whole number `kind` types, shown with a comma between its thousands and `suffix` after it
 * (`1,412x`). It is typed with or without either.
 */
export function groupedNumber(kind: NumberKind, suffix = ''): NumberKind {
  const bare = (raw: string): string => {
    const text = raw.trim();
    const ends = suffix !== '' && text.toLowerCase().endsWith(suffix);
    return ends ? text.slice(0, -suffix.length) : text;
  };
  return {
    parse: (raw) => kind.parse(bare(raw)),
    format: (value) => `${grouped(value)}${suffix}`,
  };
}

/**
 * The share `kind` types in percent (an accuracy), shown to two decimals with the sign:
 * `98.12%`. It is typed with or without the sign.
 */
export function percentNumber(kind: NumberKind): NumberKind {
  return { parse: (raw) => kind.parse(raw), format: (value) => `${(value * 100).toFixed(2)}%` };
}

/** A day as it is typed: the year, the month and the day of the month, with dashes. */
const DAY = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;

/** How a field that has no day says how one is typed. */
export const DAY_FORMAT = 'YYYY-MM-DD';

/** The day (UTC) the time `ms` is in, as it is typed: `2024-02-29`. */
export function dayText(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * The time a typed day stands for, the start of that day in UTC; undefined when the text is not
 * a day of the calendar (`2021-02-29`) or the day is outside `limits`.
 */
export function parseDay(raw: string, limits: { min: number; max: number }): number | undefined {
  const match = DAY.exec(raw);
  if (match === null) return undefined;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  // A day the month does not have rolls over into the next month: it is no day.
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1) return undefined;
  if (date.getUTCDate() !== day) return undefined;
  return time >= limits.min && time <= limits.max ? time : undefined;
}
