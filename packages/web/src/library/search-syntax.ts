/**
 * The search box's syntax: free text mixed with osu!-style conditions, for example
 * `camellia ar>9 stars>=6.5 length<2:30 diff="hard insane"`. The search box and the filter
 * panel edit the same {@link LibraryFilter}: typing parses the box into it
 * ({@link parseSearch}, {@link filterFromSearch}); changing the panel or removing a chip rewrites
 * the box from it ({@link formatSearch}).
 *
 * Grammar (whitespace separates tokens; nothing else is special):
 *
 * - A condition is `<key><operator><value>` with no spaces. Keys are case-insensitive:
 *   `stars`/`star`/`sr`, `ar`, `cs`, `od`, `hp`, `length`/`len`, `bpm` (ranges) and
 *   `diff`/`d` (difficulty name). Operators: `>`, `>=`, `<`, `<=`, `=`, and `:` (same as `=`).
 * - A range value is a non-negative decimal number with `.` as separator (`6`, `6.5`, `.5`);
 *   for `length` also `m:ss` (`2:30` = 150 seconds; seconds 0–59, one or two digits).
 * - A name value runs to the next whitespace, or is quoted: `diff="hard insane"` (the closing
 *   quote may be missing at the end of the input, while typing). Only `=` and `:` apply to
 *   names; `diff>x` is free text.
 * - A token with a known key and operator but an empty or invalid value (`ar>`, `ar>x`,
 *   `length=1:75`) is incomplete: ignored, neither a condition nor text, so typing `ar>9` does
 *   not flash `ar>` as text.
 * - A number may not end in a dot: `stars>6.` is incomplete (still typing), not 6.
 * - A quoted value ends at its closing quote; anything right after it, up to the next
 *   whitespace, starts a new token (`diff="hard"x` is the name `hard` and the text `x`).
 * - Every other token is free text, including unknown keys (`foo>3`) and lone operators.
 *   Quotes in free text are ordinary characters: `"blue zenith"` is the two words `"blue` and
 *   `zenith"`, matched literally (there are no phrase searches).
 */

import { OPEN_RANGE, RANGE_KEYS } from './filter.ts';
import type { LibraryFilter, RangeFilter, RangeKey } from './filter.ts';

export type ComparisonOperator = '<' | '<=' | '>' | '>=' | '=';

/** Where a token is in the input: UTF-16 offsets, `end` exclusive (for highlighting). */
export interface TokenSpan {
  readonly start: number;
  readonly end: number;
}

/** `ar>9`: a bound on a range. `value` is in the range's unit (seconds for `length`). */
export interface RangeCondition {
  readonly kind: 'range';
  readonly key: RangeKey;
  /** `:` is reported as `=`. */
  readonly operator: ComparisonOperator;
  readonly value: number;
  readonly span: TokenSpan;
}

/** `diff=insane`: text the difficulty name must contain. `value` has its quotes removed. */
export interface NameCondition {
  readonly kind: 'name';
  readonly value: string;
  readonly span: TokenSpan;
}

/** A word of free text. */
export interface TextTerm {
  readonly kind: 'text';
  readonly value: string;
  readonly span: TokenSpan;
}

/** A condition still being typed (see the grammar); ignored. */
export interface IncompleteCondition {
  readonly kind: 'incomplete';
  readonly span: TokenSpan;
}

export type SearchToken = RangeCondition | NameCondition | TextTerm | IncompleteCondition;

/** The search box's content, parsed. */
export interface ParsedSearch {
  /** Every token, in input order. */
  readonly tokens: readonly SearchToken[];
  /** The text terms joined by single spaces: `LibraryFilter.text`. */
  readonly text: string;
}

/** The keys of the syntax, lower-cased, and what they set. */
const KEYS: ReadonlyMap<string, RangeKey | 'name'> = new Map([
  ['stars', 'stars'],
  ['star', 'stars'],
  ['sr', 'stars'],
  ['ar', 'ar'],
  ['cs', 'cs'],
  ['od', 'od'],
  ['hp', 'hp'],
  ['length', 'length'],
  ['len', 'length'],
  ['bpm', 'bpm'],
  ['diff', 'name'],
  ['d', 'name'],
]);

/** A key followed by an operator, at the start of a token (longer operators first). */
const CONDITION_START = /^([A-Za-z]+)(>=|<=|>|<|=|:)/;
const NUMBER = /^(?:\d+(?:\.\d+)?|\.\d+)$/;
const MINUTES_SECONDS = /^(\d+):(\d{1,2})$/;
const WHITESPACE = /\s/;

/** The value of a range condition in the range's unit, or null when it is empty or invalid. */
function parseRangeValue(key: RangeKey, text: string): number | null {
  if (NUMBER.test(text)) return Number(text);
  if (key !== 'length') return null;
  const match = MINUTES_SECONDS.exec(text);
  if (!match) return null;
  const seconds = Number(match[2]);
  return seconds < 60 ? Number(match[1]) * 60 + seconds : null;
}

/** Index of the first whitespace character at or after `from`, or the input's length. */
function wordEnd(input: string, from: number): number {
  let end = from;
  while (end < input.length && !WHITESPACE.test(input[end]!)) end++;
  return end;
}

/** Reads the token that starts at `start` (not whitespace); returns it and where it ends. */
function readToken(input: string, start: number): { token: SearchToken; end: number } {
  const end = wordEnd(input, start);
  const word = input.slice(start, end);
  const text = (): { token: SearchToken; end: number } => ({
    token: { kind: 'text', value: word, span: { start, end } },
    end,
  });
  const match = CONDITION_START.exec(word);
  const target = match ? KEYS.get(match[1]!.toLowerCase()) : undefined;
  if (!match || target === undefined) return text();
  const operatorText = match[2]!;
  const valueStart = start + match[0].length;

  if (target === 'name') {
    if (operatorText !== '=' && operatorText !== ':') return text();
    if (input[valueStart] === '"') {
      const close = input.indexOf('"', valueStart + 1);
      const valueEnd = close < 0 ? input.length : close;
      const tokenEnd = close < 0 ? input.length : close + 1;
      const value = input.slice(valueStart + 1, valueEnd);
      const span = { start, end: tokenEnd };
      return {
        token: value === '' ? { kind: 'incomplete', span } : { kind: 'name', value, span },
        end: tokenEnd,
      };
    }
    const value = input.slice(valueStart, end);
    const span = { start, end };
    return {
      token: value === '' ? { kind: 'incomplete', span } : { kind: 'name', value, span },
      end,
    };
  }

  const value = parseRangeValue(target, input.slice(valueStart, end));
  const span = { start, end };
  if (value === null) return { token: { kind: 'incomplete', span }, end };
  const operator: ComparisonOperator =
    operatorText === ':' ? '=' : (operatorText as ComparisonOperator);
  return { token: { kind: 'range', key: target, operator, value, span }, end };
}

/** Parses the search box's content. Never throws; any input parses. */
export function parseSearch(input: string): ParsedSearch {
  const tokens: SearchToken[] = [];
  let position = 0;
  while (position < input.length) {
    if (WHITESPACE.test(input[position]!)) {
      position++;
      continue;
    }
    const { token, end } = readToken(input, position);
    tokens.push(token);
    position = end;
  }
  const text = tokens.flatMap((token) => (token.kind === 'text' ? [token.value] : [])).join(' ');
  return { tokens, text };
}

/**
 * `filter` with what the search box holds replaced by `parsed`: `text`, every range and
 * `difficultyName` (ranges and the name not mentioned become open / ''); the other fields
 * (sources, dates, mods, ...) are kept. Conditions apply in input order: `>`/`>=` set the
 * lower bound and `<`/`<=` the upper bound (a later one on the same side replaces an earlier
 * one), `=` sets both bounds, inclusive. The last name condition wins.
 */
export function filterFromSearch(filter: LibraryFilter, parsed: ParsedSearch): LibraryFilter {
  const ranges: Record<RangeKey, RangeFilter> = {
    stars: OPEN_RANGE,
    ar: OPEN_RANGE,
    cs: OPEN_RANGE,
    od: OPEN_RANGE,
    hp: OPEN_RANGE,
    length: OPEN_RANGE,
    bpm: OPEN_RANGE,
  };
  let difficultyName = '';
  for (const token of parsed.tokens) {
    if (token.kind === 'name') difficultyName = token.value;
    if (token.kind !== 'range') continue;
    const { key, operator, value } = token;
    const range = ranges[key];
    if (operator === '=') {
      ranges[key] = { min: { value, inclusive: true }, max: { value, inclusive: true } };
    } else if (operator === '>' || operator === '>=') {
      ranges[key] = { ...range, min: { value, inclusive: operator === '>=' } };
    } else {
      ranges[key] = { ...range, max: { value, inclusive: operator === '<=' } };
    }
  }
  return { ...filter, text: parsed.text, ranges, difficultyName };
}

/**
 * `value` as the shortest plain decimal that parses back to exactly `value`, with no exponent
 * (which the syntax does not accept): `9.25`, `0.005`, `0.0000001`. Infinity (typed as a
 * digit string too long for a double) is written as such a digit string again.
 */
function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return `1${'0'.repeat(400)}`;
  const shortest = String(value);
  const exponentForm = /^(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(shortest);
  if (!exponentForm) return shortest;
  // Below 1e-6 or from 1e21 up: move the point by hand, keeping the same digits.
  const digits = exponentForm[1]! + (exponentForm[2] ?? '');
  const exponent = Number(exponentForm[3]);
  return exponent < 0
    ? `0.${'0'.repeat(-exponent - 1)}${digits}`
    : `${digits}${'0'.repeat(exponent + 1 - digits.length)}`;
}

/**
 * The search box's content for `filter`: its text, then one condition per bound in
 * `RANGE_KEYS` order (`key=v` when both bounds are equal and inclusive, else `key>=v` /
 * `key>v` then `key<=v` / `key<v`), then `diff=<name>` (quoted when it contains whitespace;
 * any `"` in the name is dropped). Only lower-case canonical keys are written.
 *
 * Numbers are written exactly, as the shortest decimal that parses back to the same value
 * (`length` in seconds). They are not rounded to the range's `decimals`: `ar>9.25` and
 * `stars>0.005` stay as typed when a chip or the panel rewrites the box. The panel should
 * therefore store slider values rounded to its step (`0.1 * 3` is `0.30000000000000004` and
 * would be written so).
 *
 * Round trip: `filterFromSearch(filter, parseSearch(formatSearch(filter)))` gives back the same
 * text, ranges and name for any filter with non-negative bounds, so in particular for any
 * filter parsed from the search box.
 */
export function formatSearch(filter: LibraryFilter): string {
  const parts = filter.text.split(/\s+/).filter((word) => word !== '');
  for (const key of RANGE_KEYS) {
    const { min, max } = filter.ranges[key];
    const low = min === null ? null : formatNumber(min.value);
    const high = max === null ? null : formatNumber(max.value);
    if (min?.inclusive && max?.inclusive && min.value === max.value) {
      parts.push(`${key}=${low}`);
      continue;
    }
    if (min !== null) parts.push(`${key}${min.inclusive ? '>=' : '>'}${low}`);
    if (max !== null) parts.push(`${key}${max.inclusive ? '<=' : '<'}${high}`);
  }
  const name = filter.difficultyName.replaceAll('"', '');
  if (name !== '') parts.push(WHITESPACE.test(name) ? `diff="${name}"` : `diff=${name}`);
  return parts.join(' ');
}
