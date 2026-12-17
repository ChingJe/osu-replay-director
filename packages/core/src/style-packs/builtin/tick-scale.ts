/**
 * The ticks of a scale: marks one pixel wide at an even pitch, every `every`-th one longer. The
 * scales of the health bars, the strain graphs and the thumbnail's rule and the reticle of the
 * grade all draw theirs with these.
 */

import type { StyleNode } from '../types.ts';

/** The test, inside a repeat, of a tick that is a long one. */
export function longTick(every: number): string {
  return `mod(index, ${every}) == 0`;
}

/** The height of a tick of a repeat: `long` at every `every`-th, `short` at the others. */
export function tickHeight(every: number, long: number | string, short: number | string): string {
  return `${longTick(every)} ? ${long} : ${short}`;
}

/** What a row of ticks is drawn from. */
export interface TickRow {
  /** The id of the repeat; the tick in it is `itemId`. */
  readonly id: string;
  readonly itemId: string;
  readonly count: number;
  readonly every: number;
  readonly long: number | string;
  readonly short: number | string;
  /** Where a tick stands across, an expression of `index`. */
  readonly x: string;
  /** Where a tick stands down, from the test of a long one and its height. */
  readonly y: string | ((isLong: string, height: string) => string);
  readonly fill: string;
  /** The place of the repeat itself, when its ticks are not placed from the group's origin. */
  readonly at?: { readonly x: number | string; readonly y: number | string };
}

/** A repeat of one pixel wide ticks. */
export function tickRow(row: TickRow): StyleNode {
  const isLong = longTick(row.every);
  const height = tickHeight(row.every, row.long, row.short);
  return {
    type: 'repeat',
    id: row.id,
    count: row.count,
    max: row.count,
    ...(row.at === undefined ? {} : { ...row.at, width: 0, height: 0 }),
    item: {
      type: 'rect',
      id: row.itemId,
      x: row.x,
      y: typeof row.y === 'string' ? row.y : row.y(isLong, height),
      width: 1,
      height,
      fill: row.fill,
    },
  };
}
