/**
 * Corner brackets, an L at each corner of a box, and the groups that carry them: a text in
 * brackets and brackets round a box whose size is not known. A look that has no brackets never
 * calls these.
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
  readonly padLeft?: number | string;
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
  // With the height known the bottom brackets are placed by it: a group that hugs its content
  // measures a bracket by where it is placed and not by its `translate`, and a bracket placed at
  // `100%` below a left edge moved by `translate` is drawn too far left.
  const bottom =
    spec.height === undefined
      ? '100%'
      : typeof spec.height === 'number'
        ? spec.height - arm
        : `(${spec.height}) - ${arm}`;
  const lift = spec.height === undefined ? -arm : 0;
  // The brackets of the left edge are moved by `translate`, as a polygon placed at a negative
  // `x` is not drawn where it says.
  const left: number | string =
    spec.padLeft === undefined || spec.padLeft === 0
      ? 0
      : typeof spec.padLeft === 'number'
        ? -spec.padLeft
        : `-(${spec.padLeft})`;
  const corner = (
    name: string,
    x: number | string,
    y: number | string,
    translate: readonly [number | string, number | string] | null,
    points: readonly (readonly [number, number])[],
  ): StyleNode => ({
    ...bracket(`${id}-${name}`, points, stroke, colour),
    x,
    y,
    ...(translate === null ? {} : { translate }),
  });
  const all = [
    corner('tl', 0, 0, left === 0 ? null : [left, 0], [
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
      0,
      bottom,
      [left, lift],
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
      [-arm, lift],
      [
        [0, arm - half],
        [arm - half, arm - half],
        [arm - half, 0],
      ],
    ),
  ];
  return spec.bottomOnly === true ? all.filter((node) => /-b[lr]$/.test(String(node.id))) : all;
}

/** Corner brackets: how long each arm is and how thick the line. */
export interface BracketLine {
  readonly arm: number;
  readonly stroke: number;
}

/** A text in small brackets: the room round it, `[top, right, bottom, left]`, px. */
export interface BracketTag extends BracketLine {
  readonly pad: readonly [number, number, number, number];
}

/**
 * A text in small brackets: a group that hugs it and takes its place, entrance and visibility,
 * with a strut for the height (a hugging group's padding moves nothing but its right edge and
 * bottom, so the text is moved by hand) and the brackets as shapes of the group. `size` is the
 * text's size and `text` a text node with its own place.
 */
export function bracketTag(text: StyleNode, tag: BracketTag, size: number): StyleNode {
  const [top, right, bottom, left] = tag.pad;
  const { x, y, visible, opacity, translate, ...rest } = text;
  const id = String(text.id);
  return {
    type: 'group',
    id: `${id}-tag`,
    hug: true,
    padding: [0, right, 0, 0],
    ...(x === undefined ? {} : { x }),
    ...(y === undefined ? {} : { y }),
    ...(visible === undefined ? {} : { visible }),
    ...(opacity === undefined ? {} : { opacity }),
    ...(translate === undefined ? {} : { translate }),
    children: [
      {
        type: 'rect',
        id: `${id}-strut`,
        x: 0,
        y: 0,
        width: 0,
        height: Math.round(size * 1.35) + top + bottom,
      },
      { ...rest, x: left, y: top + Math.round(size * 0.675), valign: 'middle' },
      ...cornerBrackets(`${id}-br`, tag),
    ],
  };
}
