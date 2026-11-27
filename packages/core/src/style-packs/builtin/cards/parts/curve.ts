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

/** The area and line of a series (or its columns, or its line alone, by the look). */
export function areaSeries(context: PartContext, spec: SeriesSpec): StyleNode {
  const style = context.tokens.curve;
  const { width, height } = spec;
  const visible = spec.visible === undefined ? {} : { visible: spec.visible };
  switch (style.kind) {
    case 'area':
      return {
        type: 'polygon',
        id: spec.id,
        ...visible,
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
    case 'line':
      // The line alone, without an area under it.
      return {
        type: 'polygon',
        id: spec.id,
        ...visible,
        each: spec.list,
        pointX: `item.x * ${num(width)}`,
        pointY: `${num(height)} - (${spec.value}) * ${num(height)}`,
        close: 'none',
        stroke: { width: style.lineWidth, colour: spec.colour, cap: 'round', join: 'round' },
      };
    case 'columns': {
      // The series cut into columns, each as high as the largest value of its part of the list.
      const count = context.tests.use(`min(${style.bins}, length(${spec.list}))`);
      const column = `${num(width)} / ${count}`;
      const gap = style.shadow > 0 ? 3 : 2;
      const high = `(${spec.value}) * ${num(height)}`;
      return {
        type: 'repeat',
        id: spec.id,
        ...visible,
        each: `bins(${spec.list}, ${style.bins})`,
        max: style.bins,
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        item:
          style.shadow > 0
            ? {
                type: 'group',
                id: `${spec.id}-column`,
                x: `index * (${column})`,
                width: 0,
                height: 0,
                children: [
                  {
                    type: 'rect',
                    id: `${spec.id}-shadow`,
                    x: style.shadow,
                    y: `${num(height)} - ${high} + ${style.shadow}`,
                    width: `${column} - ${gap}`,
                    height: high,
                    fill: '#000000',
                  },
                  {
                    type: 'rect',
                    id: `${spec.id}-bar`,
                    y: `${num(height)} - ${high}`,
                    width: `${column} - ${gap}`,
                    height: high,
                    fill: spec.colour,
                  },
                ],
              }
            : {
                type: 'rect',
                id: `${spec.id}-bar`,
                x: `index * (${column})`,
                y: `${num(height)} - ${high}`,
                width: `${column} - ${gap}`,
                height: high,
                fill: spec.colour,
              },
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
