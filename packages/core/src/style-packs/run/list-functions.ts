/**
 * The functions of the expression language that work on lists (`slice`, `take`, `bins`, `indexOf`;
 * `length` is in `text-functions.ts` with the one of texts). They are pure and cost time
 * linear in the list, and a list is never longer than the list value it comes from.
 */

import { STYLE_PACK_LIMITS } from '../../styles/style-pack-limits.ts';
import type { Item, Value } from './values.ts';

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

/**
 * The list cut into `n` bins, or as it is when it has at most `n` items: bin i holds the items
 * from ⌊i·L/n⌋ up to (not including) ⌊(i+1)·L/n⌋ (L is the length), so every item is in exactly
 * one bin and no bin is empty. A bin is one item: for each field that has numbers, the largest
 * of the bin's finite ones (no value when it has none), and for any other field the first item's.
 * Null when `n` is not a whole number from 1 to `STYLE_PACK_LIMITS.bins`.
 */
export function binItems(items: readonly Item[], n: number): readonly Item[] | null {
  if (!Number.isInteger(n) || n < 1 || n > STYLE_PACK_LIMITS.bins) return null;
  const length = items.length;
  if (length <= n) return items;
  const bins: Item[] = [];
  for (let bin = 0; bin < n; bin++) {
    const from = Math.floor((bin * length) / n);
    const to = Math.floor(((bin + 1) * length) / n);
    const first = items[from]!;
    const merged: Record<string, Value> = {};
    for (const field of Object.keys(first)) {
      merged[field] = binField(items, from, to, field);
    }
    bins.push(merged);
  }
  return bins;
}

/** The value of `field` for the bin of `items[from..to)`: the largest number, or the first item's. */
function binField(items: readonly Item[], from: number, to: number, field: string): Value {
  let largest: number | null = null;
  let numeric = false;
  for (let at = from; at < to; at++) {
    const value = items[at]![field];
    if (typeof value !== 'number') continue;
    numeric = true;
    if (Number.isFinite(value) && (largest === null || value > largest)) largest = value;
  }
  return numeric ? largest : (items[from]![field] ?? null);
}

/** The place of the first item whose boolean `field` is true; null when there is none. */
export function indexOfItem(items: readonly Item[], field: string): number | null {
  const at = items.findIndex((item) => item[field] === true);
  return at < 0 ? null : at;
}
