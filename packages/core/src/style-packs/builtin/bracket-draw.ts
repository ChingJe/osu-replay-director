/**
 * What the Visor look draws with: corner brackets (an L at each corner of a box) and the dark
 * edge of its text. A look that has no brackets never calls these.
 */

import type { StyleNode } from '../types.ts';

/** `value` less `by` px: a number or an expression. */
function less(value: number | string, by: number): number | string {
  return typeof value === 'number' ? value - by : `(${value}) - ${by}`;
}

/** One bracket: an open polygon of three points, `stroke` px thick, square at its ends. */
function bracket(
  id: string,
  points: readonly (readonly [number | string, number | string])[],
  stroke: number,
  colour: string,
): StyleNode {
  return {
    type: 'polygon',
    id,
    points,
    close: 'none',
    stroke: { width: stroke, colour, cap: 'butt', join: 'miter' },
  };
}

/** What a set of four brackets is drawn from. */
export interface BracketsSpec {
  readonly x?: number | string;
  readonly y?: number | string;
  readonly width: number | string;
  readonly height: number | string;
  /** How long each arm of a bracket is. */
  readonly arm: number;
  readonly stroke?: number;
  readonly colour?: string;
  readonly visible?: string;
  readonly opacity?: string;
}

/**
 * Four brackets round a box `width` by `height`, each an L whose arms are `arm` long, drawn
 * inside the box. They are a group named `id`; its brackets are `<id>-tl`, `-tr`, `-bl`, `-br`.
 */
export function brackets(id: string, spec: BracketsSpec): StyleNode {
  const { width, height, arm } = spec;
  const stroke = spec.stroke ?? 2;
  const colour = spec.colour ?? 'theme.accent';
  const half = stroke / 2;
  return {
    type: 'group',
    id,
    ...(spec.x === undefined || spec.x === 0 ? {} : { x: spec.x }),
    ...(spec.y === undefined || spec.y === 0 ? {} : { y: spec.y }),
    ...(spec.visible === undefined ? {} : { visible: spec.visible }),
    ...(spec.opacity === undefined ? {} : { opacity: spec.opacity }),
    width,
    height,
    children: [
      bracket(
        `${id}-tl`,
        [
          [arm, half],
          [half, half],
          [half, arm],
        ],
        stroke,
        colour,
      ),
      bracket(
        `${id}-tr`,
        [
          [less(width, arm), half],
          [less(width, half), half],
          [less(width, half), arm],
        ],
        stroke,
        colour,
      ),
      bracket(
        `${id}-bl`,
        [
          [half, less(height, arm)],
          [half, less(height, half)],
          [arm, less(height, half)],
        ],
        stroke,
        colour,
      ),
      bracket(
        `${id}-br`,
        [
          [less(width, arm), less(height, half)],
          [less(width, half), less(height, half)],
          [less(width, half), less(height, arm)],
        ],
        stroke,
        colour,
      ),
    ],
  };
}

/** What the brackets of a box whose size is not known are drawn from. */
export interface CornerBracketsSpec {
  readonly arm: number;
  readonly stroke?: number;
  readonly colour?: string;
  /** How far the box's left edge stands left of the group's origin (the padding that moves the content). */
  readonly padLeft?: number;
  /** The box's height when it is known; the group's own height (`100%`) when left out. */
  readonly height?: number | string;
  /** Only the bottom pair of the four. */
  readonly bottomOnly?: boolean;
}

/**
 * The four brackets as shapes of the group they are put in, placed by a share of its size
 * (`100%`), for a group that hugs its content. Each is drawn with points of its own, inside an
 * arm by arm square, and moved by `translate` (a polygon with negative points is not drawn
 * where they say).
 */
export function cornerBrackets(id: string, spec: CornerBracketsSpec): StyleNode[] {
  const { arm } = spec;
  const stroke = spec.stroke ?? 2;
  const colour = spec.colour ?? 'theme.accent';
  const half = stroke / 2;
  const bottom = spec.height ?? '100%';
  const corner = (
    name: string,
    x: number | string,
    y: number | string,
    translate: readonly [number, number] | null,
    points: readonly (readonly [number, number])[],
  ): StyleNode => ({
    ...bracket(`${id}-${name}`, points, stroke, colour),
    x,
    y,
    ...(translate === null ? {} : { translate }),
  });
  const all = [
    corner('tl', -(spec.padLeft ?? 0), 0, null, [
      [arm, half],
      [half, half],
      [half, arm],
    ]),
    corner(
      'tr',
      '100%',
      0,
      [-arm, 0],
      [
        [0, half],
        [arm - half, half],
        [arm - half, arm],
      ],
    ),
    corner(
      'bl',
      -(spec.padLeft ?? 0),
      bottom,
      [0, -arm],
      [
        [half, 0],
        [half, arm - half],
        [arm, arm - half],
      ],
    ),
    corner(
      'br',
      '100%',
      bottom,
      [-arm, -arm],
      [
        [0, arm - half],
        [arm - half, arm - half],
        [arm - half, 0],
      ],
    ),
  ];
  return spec.bottomOnly === true ? all.filter((node) => /-b[lr]$/.test(String(node.id))) : all;
}
