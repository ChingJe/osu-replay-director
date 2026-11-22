/**
 * The curves of a card: a series of a list drawn as an area under a line, and the clipped group
 * that uncovers a chart from the left.
 */

import type { StyleNode } from '../../../types.ts';
import { num } from '../expr.ts';
import type { Timing } from '../motion.ts';
import { unhandled } from './common.ts';
import type { PartContext } from './common.ts';

export interface SeriesSpec {
  readonly id: string;
  /** The list the series is of: each item has `x`, 0 to 1 along the chart. */
  readonly list: string;
  /** The height of an item as a share of the chart's height, 0 to 1 (an expression of `item`). */
  readonly value: string;
  readonly width: number;
  readonly height: number;
  readonly colour: string;
  /** The opacity of the area under the line; null: the line alone is drawn. */
  readonly fill: number | null;
  /** An expression that is true while the series is drawn. */
  readonly visible?: string;
}

/** The area and line of a series. */
export function areaSeries(context: PartContext, spec: SeriesSpec): StyleNode {
  const style = context.tokens.curve;
  switch (style.kind) {
    case 'area': {
      const { width, height } = spec;
      return {
        type: 'polygon',
        id: spec.id,
        ...(spec.visible === undefined ? {} : { visible: spec.visible }),
        each: spec.list,
        pointX: `item.x * ${num(width)}`,
        pointY: `${num(height)} - (${spec.value}) * ${num(height)}`,
        // The area is closed along the baseline; the stroke follows the series alone.
        before: [['first.x', num(height)]],
        after: [['last.x', num(height)]],
        strokePoints: true,
        fill: spec.fill === null ? 'alpha(#000000, 0)' : `alpha(${spec.colour}, ${num(spec.fill)})`,
        stroke: { width: style.lineWidth, colour: spec.colour, cap: 'round', join: 'round' },
      };
    }
    default:
      return unhandled('curve', style.kind);
  }
}

/** A clipped group at (`x`, `y`) that is uncovered from the left (`reveal`) over `timing`. */
export function revealed(
  context: PartContext,
  spec: {
    readonly id: string;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
  timing: Timing,
  children: readonly StyleNode[],
): StyleNode {
  return {
    type: 'group',
    id: spec.id,
    x: spec.x,
    y: spec.y,
    height: spec.height,
    clip: true,
    ...context.motions.reveal(spec.width, timing),
    children: [...children],
  };
}
