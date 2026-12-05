/** What a person can type into the fields of a row of scores, as plain rules. */

/** Mods as typed: nothing is `none`, `nm`, `-` or a dash. */
const NO_MODS = /^(none|nm|-|—)$/i;
/** Acronyms of two letters or digits each, written together (`HDDT`). */
const MODS_TEXT = /^(?:[A-Za-z0-9]{2}){1,8}$/;

/** The mods a text writes (upper case; '' for none); undefined when it is not mods. */
export function parseMods(raw: string): string | undefined {
  if (NO_MODS.test(raw)) return '';
  return MODS_TEXT.test(raw) ? raw.toUpperCase() : undefined;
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

/** Whether the times `a` and `b` are in the same day (UTC). */
export function sameDay(a: number, b: number): boolean {
  return dayText(a) === dayText(b);
}
