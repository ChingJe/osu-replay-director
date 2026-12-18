/**
 * The curves of a card: a series of a list drawn as an area under a line, and the clipped group
 * that uncovers a chart from the left.
 */

import type { StyleNode } from '../../../types.ts';
import { CLEAR } from '../../shared.ts';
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
  /**
   * Where the series starts, as a share of the chart's height (an expression of `item`): the
   * value of the series stacked under it. Columns are drawn from there up, so that they do not
   * lie over the columns under them; an area is drawn from the baseline whatever this says.
   */
  readonly base?: string;
  readonly width: number;
  readonly height: number;
  readonly colour: string;
  /** The opacity of the area under the line; null: the line alone is drawn. */
  readonly fill: number | null;
  /** An expression that is true while the series is drawn. */
  readonly visible?: string;
  /**
   * Draws the second ink's copy of a series of columns instead of the series: the columns in
   * `fill`, `off` px right and down of where they stand, named `<id>-ink` and `<id>-bar-ink`.
   */
  readonly ink?: { readonly fill: string; readonly off: number };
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
        fill: spec.fill === null ? CLEAR : `alpha(${spec.colour}, ${num(spec.fill)})`,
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
      // Every edge is on a whole unit of the chart, so that a chart drawn at its own size has no
      // column that half covers a pixel: the columns are all as wide, a whole number of units no
      // wider than before, and the gaps between them take what is left over (never less than the
      // gap, so that a shadow still ends where the next column starts). The column of a series
      // stacked under another ends where that one starts: on a pixel both half covered, the
      // colour under would show through.
      const gap = style.shadow > 0 ? 3 : 2;
      // A column is at least two units wide: a chart too narrow for all the columns of the look
      // gets fewer, so that a column of one unit does not turn faint where a unit is less than a
      // pixel.
      const bins = Math.max(1, Math.min(style.bins, Math.floor(width / (gap + 2))));
      const count = context.tests.use(`min(${bins}, length(${spec.list}))`);
      const column = `${num(width)} / ${count}`;
      const left = `round(index * (${column}))`;
      const columnWidth = `max(1, floor(${column}) - ${gap})`;
      const top = `round(${num(height)} - (${spec.value}) * ${num(height)})`;
      const bottom =
        spec.base === undefined
          ? num(height)
          : `round(${num(height)} - (${spec.base}) * ${num(height)})`;
      const { ink } = spec;
      const point = style.shard;
      const wide = `(${columnWidth})`;
      const high = `(${bottom} - ${top})`;
      const tip = `min(${point ?? 0}, ${high})`;
      const body: StyleNode = {
        type: 'rect',
        id: ink === undefined ? `${spec.id}-bar` : `${spec.id}-bar-ink`,
        y: ink === undefined ? top : `(${top}) + ${ink.off}`,
        width: columnWidth,
        height: `${bottom} - ${top}`,
        fill: ink === undefined ? spec.colour : ink.fill,
      };
      // A pointed column is a rectangle under a triangle. Every column as high as the tip has the
      // same triangle, so those triangles are one picture and the rectangles another, where a
      // polygon of the whole column would be a picture of its own for every height; a column
      // shorter than the tip is all triangle, as high as it is.
      const pointed = point !== undefined && ink === undefined;
      const parts: StyleNode[] = pointed
        ? [
            { ...body, y: `${top} + ${tip}`, height: `${high} - ${tip}` },
            {
              type: 'polygon',
              id: `${spec.id}-tip`,
              y: top,
              points: [
                [0, tip],
                [`${wide} / 2`, 0],
                [wide, tip],
              ],
              fill: spec.colour,
            },
          ]
        : [body];
      const barLeft = ink === undefined ? left : `(${left}) + ${ink.off}`;
      const columnItem = (): StyleNode => {
        if (style.shadow > 0) {
          return {
            type: 'group',
            id: `${spec.id}-column`,
            x: left,
            width: 0,
            height: 0,
            children: [
              {
                // The shadow of the whole column under this part's top: the shadows of the
                // parts under it fall on the same place, and their columns cover the rest.
                type: 'rect',
                id: `${spec.id}-shadow`,
                x: style.shadow,
                y: `${top} + ${style.shadow}`,
                width: columnWidth,
                height: `${num(height)} - ${top}`,
                fill: '#000000',
              },
              ...parts,
            ],
          };
        }
        if (!pointed) return { ...body, x: barLeft };
        return {
          type: 'group',
          id: `${spec.id}-column`,
          x: barLeft,
          width: 0,
          height: 0,
          children: parts,
        };
      };
      return {
        type: 'repeat',
        id: ink === undefined ? spec.id : `${spec.id}-ink`,
        ...visible,
        each: `bins(${spec.list}, ${bins})`,
        max: bins,
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        item: columnItem(),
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

/**
 * The plays per month as a stepped line: one polygon through every month, each reached by a run
 * across and then a rise or fall. The list is a variable of the pack so that its length can be
 * read.
 */
export function stepSeries(context: PartContext, spec: SeriesSpec): StyleNode {
  const { width, height } = spec;
  const series = context.tests.named('series', `bins(${spec.list}, 200)`);
  return {
    type: 'polygon',
    id: `${spec.id}-steps`,
    each: series,
    stepped: true,
    pointX: `item.x * ${num(width)}`,
    pointY: `${num(height)} - item.y * ${num(height)}`,
    close: 'none',
    stroke: {
      width: context.tokens.bracket?.steps.width ?? 2,
      colour: spec.colour,
      cap: 'butt',
      join: 'miter',
    },
  };
}
