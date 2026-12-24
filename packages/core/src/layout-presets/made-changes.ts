/**
 * What already differed from the layout preset when a project was made, so that only what the user
 * changes afterwards is told: a digest of each item's content, by item; an order as its ids.
 */

import { hashOf } from '../style-packs/run/text-functions.ts';

export type MadeChanges = Readonly<Record<string, string | readonly string[]>>;

/** Asked only of an item that differs from the layout preset's; the content is made only if needed. */
export interface MadeMemory {
  /** Whether `content` is what item `key` had when the project was made. */
  has(key: string, content: () => unknown): boolean;
  /** Whether the ids of `ids` known then are still in the order they had. */
  hasOrder(key: string, ids: readonly string[]): boolean;
}

const MAX_ITEMS = 2000;
const MAX_TEXT = 200;

/** `value` as one text on every computer: keys sorted, numbers to a thousandth. */
function canonical(value: unknown): string {
  if (typeof value === 'number') return String(Math.round(value * 1000) / 1000);
  if (typeof value !== 'object' || value === null) return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const fields = Object.entries(value)
    .filter(([, field]) => field !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, field]) => `${JSON.stringify(key)}:${canonical(field)}`);
  return `{${fields.join(',')}}`;
}

export function digestOf(content: unknown): string {
  const text = canonical(content);
  const hex = (of: string): string => hashOf(of).toString(16).padStart(8, '0');
  return hex(text) + hex(`#${text}`);
}

export function madeMemory(made: MadeChanges | null | undefined): MadeMemory {
  const of = (key: string) => (made && Object.hasOwn(made, key) ? made[key] : undefined);
  return {
    has: (key, content) => {
      // Asked on every redraw of a drag: a project with no record pays for no digest.
      const then = of(key);
      return then !== undefined && then === digestOf(content());
    },
    hasOrder: (key, ids) => {
      const then = of(key);
      if (!Array.isArray(then)) return false;
      const both = (list: readonly string[], other: readonly string[]): string =>
        JSON.stringify(list.filter((id) => other.includes(id)));
      return both(then as string[], ids) === both(ids, then as string[]);
    },
  };
}

/** A memory that has nothing and keeps all it is asked of, in `made`. */
export function recordingMemory(): { memory: MadeMemory; made: MadeChanges } {
  const made: Record<string, string | readonly string[]> = {};
  return {
    made,
    memory: {
      has: (key, content) => {
        made[key] = digestOf(content());
        return false;
      },
      hasOrder: (key, ids) => {
        made[key] = [...ids];
        return false;
      },
    },
  };
}

const isText = (value: unknown): boolean => typeof value === 'string' && value.length <= MAX_TEXT;

/** The made changes stored as `value`; null when there are none or they are not that. */
export function readMadeChanges(value: unknown): MadeChanges | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (entries.length === 0 || entries.length > MAX_ITEMS) return null;
  const read = entries.every(
    ([key, item]) =>
      isText(key) &&
      (Array.isArray(item) ? item.length <= MAX_ITEMS && item.every(isText) : isText(item)),
  );
  return read ? (value as MadeChanges) : null;
}
