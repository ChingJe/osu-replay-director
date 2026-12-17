/**
 * Corner brackets, an L at each corner of a box, and the groups that carry them: a text in
 * brackets and brackets round a box whose size is not known. A look that has no brackets never
 * calls these.
 */

import type { StyleNode } from '../types.ts';

/** Which corner of a box a bracket is at. */
type Corner = 'tl' | 'tr' | 'bl' | 'br';

/** Where the box a bracket is at ends: `100%` of the group, or a size. */
interface Edges {
  readonly right: number | string;
  readonly bottom: number | string;
  /** How far the box's left edge is moved (the brackets on it are translated by it). */
  readonly left?: number | string;
}

/**
 * Whether a bracket's `x` and `y` of 0 are written (`always`, for the shapes of a group that hugs
 * its content) or left out (`omit-zero`).
 */
type Placing = 'omit-zero' | 'always';

/** `value` less `by` px: a number or an expression. */
function less(value: number | string, by: number): number | string {
  return typeof value === 'number' ? value - by : `(${value}) - ${by}`;
}

/**
 * One bracket: an open polygon of three points, `stroke` px thick, square at its ends, at its
 * corner of the box. Every bracket of a set has the points of the top left one, turned to its
 * corner by a scale of -1 along the axes it is on the far side of, so that the four are one
 * picture and not four.
 *
 * A group that hugs its content counts the points of a shape as its extent, whatever the shape
 * is scaled by. A bracket on a far edge that is a size is therefore put where a bracket drawn
 * straight into that corner has its points (the arm and half a stroke short of the edge) and
 * moved to the edge after it is turned; at `100%`, which a group does not count, it is put on
 * the edge itself.
 */
function bracket(
  id: string,
  corner: Corner,
  line: { readonly arm: number; readonly stroke: number; readonly colour: string },
  edges: Edges,
  placing: Placing,
): StyleNode {
  const half = line.stroke / 2;
  const flipX = corner === 'tr' || corner === 'br';
  const flipY = corner === 'bl' || corner === 'br';
  const along = (flip: boolean, edge: number | string): [number | string, number] => {
    if (!flip) return [0, 0];
    return edge === '100%' ? ['100%', 0] : [less(edge, line.arm + half), line.arm + half];
  };
  const [x, moveX] = along(flipX, edges.right);
  const [y, moveY] = along(flipY, edges.bottom);
  // A shape placed by a share (`100%`) is measured after the group has its box, and not moved by
  // the group's padding as the others are: it needs no move to the left of it.
  const shiftLeft = flipX || y === '100%' ? 0 : (edges.left ?? 0);
  const moved: [number | string, number] = [flipX ? moveX : shiftLeft, moveY];
  return {
    type: 'polygon',
    id,
    ...(x === 0 && placing === 'omit-zero' ? {} : { x }),
    ...(y === 0 && placing === 'omit-zero' ? {} : { y }),
    ...(moved[0] === 0 && moved[1] === 0 ? {} : { translate: moved }),
    ...(flipX || flipY ? { scale: [flipX ? -1 : 1, flipY ? -1 : 1] } : {}),
    points: [
      [line.arm, half],
      [half, half],
      [half, line.arm],
    ],
    close: 'none',
    stroke: { width: line.stroke, colour: line.colour, cap: 'butt', join: 'miter' },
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
  const line = { arm, stroke: spec.stroke ?? 2, colour: spec.colour ?? 'theme.accent' };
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
      ...(['tl', 'tr', 'bl', 'br'] as const).map((corner) =>
        bracket(`${id}-${corner}`, corner, line, { right: width, bottom: height }, 'omit-zero'),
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
 * (`100%`), for a group that hugs its content. They are drawn as those of {@link brackets} are.
 */
export function cornerBrackets(id: string, spec: CornerBracketsSpec): StyleNode[] {
  const line = { arm: spec.arm, stroke: spec.stroke ?? 2, colour: spec.colour ?? 'theme.accent' };
  // The left edge is `padLeft` left of the group's origin; the brackets there are moved by it.
  const left: number | string =
    spec.padLeft === undefined || spec.padLeft === 0
      ? 0
      : typeof spec.padLeft === 'number'
        ? -spec.padLeft
        : `-(${spec.padLeft})`;
  const edges = { right: '100%', bottom: spec.height ?? '100%', left };
  const all = (['tl', 'tr', 'bl', 'br'] as const).map((corner) =>
    bracket(`${id}-${corner}`, corner, line, edges, 'always'),
  );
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
