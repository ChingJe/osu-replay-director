/**
 * The numbers a renderer needs to draw a gradient: where each stop is (those written without a
 * position are spread between their neighbours), and the radius and the stops of a radial
 * gradient laid over a box. Pure, so that every renderer draws the same gradient.
 */

import type { GradientStop } from './values.ts';

/**
 * The position of every stop, 0 along the gradient to 1: a stop without one is spread evenly
 * between the stops around it, the first is at 0 and the last at 1 when they have none.
 */
export function stopPositions(stops: readonly GradientStop[]): number[] {
  const last = stops.length - 1;
  const positions = stops.map((stop, index) =>
    stop.at !== null ? stop.at : index === 0 ? 0 : index === last ? 1 : null,
  );
  for (let at = 0; at < positions.length; at++) {
    if (positions[at] !== null) continue;
    let next = at + 1;
    while (positions[next] === null) next++;
    const from = positions[at - 1]!;
    const to = positions[next]!;
    for (let k = at; k < next; k++) {
      positions[k] = from + ((to - from) * (k - at + 1)) / (next - at + 1);
    }
  }
  return positions as number[];
}

/**
 * The radius of a radial gradient over a box `width` × `height`: from the centre of the box to
 * its farthest corner (the CSS `circle` that is not given a size).
 */
export function radialRadius(width: number, height: number): number {
  return Math.hypot(width, height) / 2;
}

/** A radial gradient laid over a box, ready for a renderer whose stops lie from 0 to 1. */
export interface RadialLayout {
  /** The radius the stops from 0 to 1 are spread over, px: the box's reach, or beyond it. */
  readonly radius: number;
  /** The stops' positions along that radius, each 0 to 1 and none before the one before it. */
  readonly offsets: readonly number[];
}

/**
 * The layout of a radial gradient of `stops` over a box: the radius to the farthest corner, made
 * longer when a stop lies beyond it (a position above 100 % is a share of the first radius) so
 * that every position fits between 0 and 1; a position below 0 is taken as 0, and one that is
 * before the stop before it is taken as that one's (as CSS does).
 */
export function radialLayout(
  stops: readonly GradientStop[],
  width: number,
  height: number,
): RadialLayout {
  const raw = stopPositions(stops);
  let before = 0;
  const positions = raw.map((position) => {
    before = Math.max(before, position);
    return before;
  });
  const reach = Math.max(1, ...positions);
  return { radius: radialRadius(width, height) * reach, offsets: positions.map((p) => p / reach) };
}
