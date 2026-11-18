/**
 * The functions of the expression language that work on lists (`slice`, `take`, `indexOf`;
 * `length` is in `text-functions.ts` with the one of texts). They are pure and cost time
 * linear in the list, and a list is never longer than the list value it comes from.
 */

import type { Item } from './values.ts';

/**
 * The items of `items` from `start` up to (not including) `end`, as JavaScript's `slice` takes
 * them: a negative index counts from the end, an index out of range is held to it, a fraction
 * is cut towards zero, and a missing `end` is the end of the list.
 */
export function sliceList(items: readonly Item[], start: number, end?: number): readonly Item[] {
  return items.slice(Math.trunc(start), end === undefined ? undefined : Math.trunc(end));
}

/**
 * The first `count` items (a fraction is cut towards zero, a count below 1 gives none). With
 * `field`, a boolean field: when none of those items has it true and a later item has, the
 * first such item takes the place of the last of the `count` (so that, say, the row of the play
 * being shown is always among the rows that fit).
 */
export function takeItems(items: readonly Item[], count: number, field?: string): readonly Item[] {
  const n = Math.trunc(count);
  if (!(n >= 1)) return [];
  const first = items.slice(0, n);
  if (field === undefined || items.length <= n || first.some((item) => item[field] === true)) {
    return first;
  }
  const marked = items.find((item) => item[field] === true);
  return marked === undefined ? first : [...first.slice(0, n - 1), marked];
}

/** The place of the first item whose boolean `field` is true; null when there is none. */
export function indexOfItem(items: readonly Item[], field: string): number | null {
  const at = items.findIndex((item) => item[field] === true);
  return at < 0 ? null : at;
}
