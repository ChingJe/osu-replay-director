/** Low-level text helpers: those shared by the `.osu` and `skin.ini` line-based parsers, and the length of a text in bytes. */

import type { Rgb } from './types.ts';

/** Splits file content into lines, dropping a leading BOM and handling CRLF. */
export function splitLines(text: string): string[] {
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  return body.split(/\r\n|\n|\r/);
}

/** `text` without the characters at its end that `one`, an expression for one character, matches. */
export function trimEndOf(text: string, one: RegExp): string {
  let end = text.length;
  while (end > 0 && one.test(text[end - 1]!)) end--;
  return text.slice(0, end);
}

/** {@link trimEndOf}, at the start too. */
export function trimBothOf(text: string, one: RegExp): string {
  let start = 0;
  while (start < text.length && one.test(text[start]!)) start++;
  return trimEndOf(text.slice(start), one);
}

/** Returns the section name for a `[Section]` header line, otherwise null. */
export function parseSectionHeader(line: string): string | null {
  const match = /^\[([^\]]+)\]$/.exec(line);
  return match ? match[1]!.trim() : null;
}

/** Splits `Key: Value` at the first colon. Returns null when there is no colon. */
export function parseKeyValue(line: string): [key: string, value: string] | null {
  const idx = line.indexOf(':');
  if (idx < 0) return null;
  return [line.slice(0, idx).trim(), line.slice(idx + 1).trim()];
}

/**
 * Plain decimal notation with an optional exponent; excludes hex, binary, "Infinity" and the like.
 * Every part is introduced by a character the previous part cannot match (`\d+` then a `.` or an
 * `e`), so a long run of digits followed by a bad character fails in linear time.
 */
const DECIMAL_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/** Parses a finite decimal number, returning `fallback` for missing or malformed input. */
export function parseNumber(value: string | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  const trimmed = value.trim();
  if (!DECIMAL_PATTERN.test(trimmed)) return fallback;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : fallback;
}

/** Parses an integer (truncating any fraction), returning `fallback` when malformed. */
export function parseInteger(value: string | undefined, fallback: number): number {
  const n = parseNumber(value, Number.NaN);
  return Number.isNaN(n) ? fallback : Math.trunc(n);
}

/** Parses `r,g,b` (an optional alpha component is ignored). Returns null when malformed. */
export function parseRgb(value: string): Rgb | null {
  const parts = value.split(',');
  if (parts.length < 3) return null;
  const channels: number[] = [];
  for (let i = 0; i < 3; i++) {
    const n = parseNumber(parts[i], Number.NaN);
    if (Number.isNaN(n)) return null;
    channels.push(Math.min(255, Math.max(0, Math.round(n))));
  }
  return { r: channels[0]!, g: channels[1]!, b: channels[2]! };
}

/** Converts Windows path separators in a file reference to `/`. */
export function normalizePathSeparators(value: string): string {
  return value.replaceAll('\\', '/');
}

/** How {@link formatClockTime} turns a fractional number of seconds into whole ones. */
type ClockRounding = 'floor' | 'round';

/**
 * A duration as `m:ss` (or `h:mm:ss` with `hours`: the minutes then stop at 59). Negative
 * durations show as zero. `rounding` says whether a part of a second counts down (`floor`, as a
 * playing clock does) or to the nearest second (`round`, as a length or a time left does).
 */
export function formatClockTime(seconds: number, rounding: ClockRounding, hours = false): string {
  const whole = Math.max(0, rounding === 'floor' ? Math.floor(seconds) : Math.round(seconds));
  const rest = String(whole % 60).padStart(2, '0');
  if (hours) {
    const hourCount = Math.floor(whole / 3600);
    const minutes = Math.floor((whole % 3600) / 60);
    if (hourCount > 0) return `${hourCount}:${String(minutes).padStart(2, '0')}:${rest}`;
    return `${minutes}:${rest}`;
  }
  return `${Math.floor(whole / 60)}:${rest}`;
}

/** `YYYY-MM-DD` from calendar fields (`month` is 1-12). */
function dateToken(year: number, month: number, day: number): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** `YYYY-MM-DD` of a timestamp, in local time. */
export function localDateToken(timestamp: number): string {
  const date = new Date(timestamp);
  return dateToken(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

/**
 * `YYYY-MM-DD` in the zone `utcOffset` minutes ahead of UTC, so that it is the same on every
 * computer; null: in local time ({@link localDateToken}).
 */
export function zonedDateToken(timestamp: number, utcOffset: number | null): string {
  if (utcOffset === null) return localDateToken(timestamp);
  // Shifting the instant and reading its UTC fields gives the calendar date in that zone.
  const date = new Date(timestamp + utcOffset * 60_000);
  return dateToken(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/** The digits of a whole number with a comma between its thousands: `1284` as `1,284`. */
export function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * A number rounded to a whole one with thousands separators: `1,284`, `-1,284` (`-0` is `0`).
 * Written by hand, not by `Intl`, so that it is the same on every computer.
 */
export function formatWholeNumber(value: number): string {
  const rounded = Math.round(value);
  const digits = groupThousands(String(Math.abs(rounded)));
  return rounded < 0 ? `-${digits}` : digits;
}

/** The length of `text` in UTF-8, bytes (a lone surrogate counts as the 3 bytes of U+FFFD). */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (const character of text) {
    const code = character.codePointAt(0)!;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}
