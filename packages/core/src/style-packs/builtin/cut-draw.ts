/**
 * The shapes of a look of cut corners: a plate with two cut corners and a thin outline, the accent
 * triangle in a cut corner, a diamond, and a plate that hugs its text (a cap, a hugging body and
 * a cap, because a polygon cannot take the width of what stands on it). A look that has no cut
 * corners never calls these.
 */

import type { StyleNode } from '../types.ts';
import { less } from './shared.ts';

/** The colours a look of cut corners owns: a theme has no role for them. */
export const CUT_COLOURS = {
  outline: '#5a48a0',
  dark: '#30264d',
  light: '#d9cbff',
  raised: '#2c2342',
  /** The unplayed part of the accent's layer and the spent part of a bar: between the plate and the outline. */
  dim: '#4a3d6a',
} as const;

/** The ink on a plate in the accent: dark when the accent is light enough to need it. */
export const CUT_ON_ACCENT = '(luma(theme.accent) > 0.18 ? #111111 : #ffffff)';

/** The width of the outline of a plate with cut corners. */
export const CUT_STROKE = 1.5;

/** Which corners of a plate are cut. */
export type CutCorners = 'tl br' | 'tl bl' | 'tr br' | 'tl' | 'br';

/** How far an outline of `CUT_STROKE` reaches in from the edge of a box that it must not leave. */
export const CUT_INSET = CUT_STROKE / 2;

/**
 * The points of a box `width` by `height` (numbers or expressions) with the `corners` cut by `cut`.
 * The shape is drawn `inset` px in from the box, for a line centred on its edge that must stay
 * inside the box.
 */
export function cutPoints(
  width: number | string,
  height: number | string,
  cut: number,
  corners: CutCorners = 'tl br',
  inset = 0,
): (number | string)[][] {
  const right = less(width, inset);
  const bottom = less(height, inset);
  return [
    ...(corners.includes('tl')
      ? [
          [inset, inset + cut],
          [inset + cut, inset],
        ]
      : [[inset, inset]]),
    ...(corners.includes('tr')
      ? [
          [less(width, inset + cut), inset],
          [right, inset + cut],
        ]
      : [[right, inset]]),
    ...(corners.includes('br')
      ? [
          [right, less(height, inset + cut)],
          [less(width, inset + cut), bottom],
        ]
      : [[right, bottom]]),
    ...(corners.includes('bl')
      ? [
          [inset + cut, bottom],
          [inset, less(height, inset + cut)],
        ]
      : [[inset, bottom]]),
  ];
}

/** A plate with its corners cut and, unless `line` is null, the outline of the look (drawn inside the plate's box). */
export function cutPlate(
  id: string,
  spec: {
    readonly width: number | string;
    readonly height: number | string;
    readonly cut: number;
    readonly corners?: CutCorners;
    readonly fill: string;
    /** The outline's colour (an expression); the look's own when left out; null: no outline. */
    readonly line?: string | null;
    readonly x?: number | string;
    readonly y?: number | string;
  },
): StyleNode {
  const line = spec.line === undefined ? CUT_COLOURS.outline : spec.line;
  return {
    type: 'polygon',
    id,
    ...(spec.x === undefined || spec.x === 0 ? {} : { x: spec.x }),
    ...(spec.y === undefined || spec.y === 0 ? {} : { y: spec.y }),
    points: cutPoints(
      spec.width,
      spec.height,
      spec.cut,
      spec.corners,
      line === null ? 0 : CUT_INSET,
    ),
    fill: spec.fill,
    ...(line === null ? {} : { stroke: { width: CUT_STROKE, colour: line, join: 'miter' } }),
  };
}

/** The accent triangle that fills the top left cut of a plate whose corner is cut by `cut`. */
export function cutEdge(
  id: string,
  spec: {
    readonly cut: number;
    readonly colour?: string;
    readonly x?: number | string;
    readonly y?: number | string;
  },
): StyleNode {
  const side = spec.cut - 4;
  return {
    type: 'polygon',
    id,
    ...(spec.x === undefined || spec.x === 0 ? {} : { x: spec.x }),
    ...(spec.y === undefined || spec.y === 0 ? {} : { y: spec.y }),
    points: [
      [0, 0],
      [side, 0],
      [0, side],
    ],
    fill: spec.colour ?? 'theme.accent',
  };
}

/**
 * The mark that stands for a star: a diamond `side` px wide in `fill` with a ring of `ring` in it,
 * as two polygons named `id` and `id-ring`, `y` px down.
 */
export function diamondMark(
  id: string,
  spec: {
    readonly side: number;
    readonly fill: string;
    readonly ring: string;
    readonly y?: number;
  },
): StyleNode[] {
  const k = spec.side / 20;
  const at = (n: number): number => n * k;
  const y = spec.y === undefined ? {} : { y: spec.y };
  return [
    {
      type: 'polygon',
      id,
      ...y,
      points: [
        [at(10), 0],
        [at(20), at(10)],
        [at(10), at(20)],
        [0, at(10)],
      ],
      fill: spec.fill,
    },
    {
      type: 'polygon',
      id: `${id}-ring`,
      ...y,
      points: [
        [at(10), at(4)],
        [at(16), at(10)],
        [at(10), at(16)],
        [at(4), at(10)],
      ],
      stroke: { width: 1.5 * k, colour: spec.ring, join: 'miter' },
    },
  ];
}

/**
 * A plate that is as wide as its children plus `pad` at each side, `height` high, with the top
 * left and bottom right corners cut: a cap, a body that hugs the children and a cap. The caps
 * and the body overlap by a pixel (a gap of 0 shows a seam where they meet). The children start
 * at x 0 of the body; `strut` gives the body the plate's height.
 */
export function cutChip(
  id: string,
  spec: {
    readonly height: number | string;
    readonly cut: number;
    readonly pad: number | string;
    readonly fill: string;
    readonly children: StyleNode[];
    readonly visible?: string;
    readonly x?: number | string;
    readonly y?: number | string;
  },
): StyleNode {
  const { height, cut, fill } = spec;
  // What the body is padded by: the pad less the cap's width, which already has plate in it, and the overlap.
  const padBody =
    typeof spec.pad === 'number'
      ? Math.max(0, spec.pad - cut) + 1
      : `max(0, (${spec.pad}) - ${cut}) + 1`;
  return {
    type: 'group',
    id,
    ...(spec.visible === undefined ? {} : { visible: spec.visible }),
    ...(spec.x === undefined ? {} : { x: spec.x }),
    ...(spec.y === undefined ? {} : { y: spec.y }),
    hug: true,
    layout: { direction: 'row', gap: -1 },
    children: [
      {
        type: 'polygon',
        id: `${id}-left`,
        width: cut,
        height,
        points: [
          [0, cut],
          [cut, 0],
          [cut, height],
          [0, height],
        ],
        fill,
      },
      {
        type: 'group',
        id: `${id}-body`,
        hug: true,
        padding: [0, padBody, 0, padBody],
        children: [
          { type: 'rect', id: `${id}-fill`, width: '100%', height: '100%', fill },
          { type: 'rect', id: `${id}-rule`, x: 0, y: 0, width: 0, height },
          ...spec.children,
        ],
      },
      {
        type: 'polygon',
        id: `${id}-right`,
        width: cut,
        height,
        points: [
          [0, 0],
          [cut, 0],
          [cut, less(height, cut)],
          [0, height],
        ],
        fill,
      },
    ],
  };
}
