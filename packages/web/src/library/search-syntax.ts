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

import type { LibraryFilter, RangeKey } from './filter.ts';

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

/** Parses the search box's content. Never throws; any input parses. */
export function parseSearch(_input: string): ParsedSearch {
  throw new Error('not implemented');
}

/**
 * `filter` with what the search box holds replaced by `parsed`: `text`, every range and
 * `difficultyName` (ranges and the name not mentioned become open / ''); the other fields
 * (sources, dates, mods, ...) are kept. Conditions apply in input order: `>`/`>=` set the
 * lower bound and `<`/`<=` the upper bound (a later one on the same side replaces an earlier
 * one), `=` sets both bounds, inclusive. The last name condition wins.
 */
export function filterFromSearch(_filter: LibraryFilter, _parsed: ParsedSearch): LibraryFilter {
  throw new Error('not implemented');
}

/**
 * The search box's content for `filter`: its text, then one condition per bound in
 * `RANGE_KEYS` order (`key=v` when both bounds are equal and inclusive, else `key>=v` /
 * `key>v` then `key<=v` / `key<v`), then `diff=<name>` (quoted when it contains whitespace;
 * any `"` in the name is dropped). Numbers are written with at most the range's `decimals`
 * and no trailing zeros; `length` in whole seconds. Only lower-case canonical keys are written.
 *
 * Round trip: `filterFromSearch(filter, parseSearch(formatSearch(filter)))` gives back the same
 * text, ranges and name for any filter whose bounds are written exactly at those decimals.
 */
export function formatSearch(_filter: LibraryFilter): string {
  throw new Error('not implemented');
}
