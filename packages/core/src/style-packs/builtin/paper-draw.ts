/**
 * What the paper looks draw with, for the HUD sets, the cards and the thumbnail alike: a plate of
 * paper with the second ink slipped `off` px beside it, and the second ink's copy of a rectangle,
 * a node or a text on a plate. A look that has no second ink never calls these.
 */

import type { StyleNode } from '../types.ts';
import { CLEAR } from './shared.ts';

/** A rectangle node. */
export function rect(id: string, props: Omit<StyleNode, 'type' | 'id'>): StyleNode {
  return { type: 'rect', id, ...props };
}

/** What a plate of paper is drawn from. */
export interface PaperPlateSpec {
  readonly x?: number | string;
  readonly y?: number | string;
  readonly width: number | string;
  readonly height: number | string;
  /** The paper's colour expression. */
  readonly fill?: string;
  /** How far right and down of the paper the second ink stands. */
  readonly off: number;
  readonly visible?: string;
  /** No second ink: the plate is the paper alone. */
  readonly flat?: boolean;
  /** The second ink's colour when it is not the look's. */
  readonly shadowFill?: string;
}

/**
 * A plate of paper: the second ink `ink` `off` px right of it and below it, the paper in `fill`
 * on top. The two rectangles are named `<id>-ink` and `<id>-paper` (a node's id is unique in a
 * pack).
 */
export function plate(ink: string, id: string, spec: PaperPlateSpec): StyleNode {
  const children: StyleNode[] = [];
  if (spec.flat !== true) {
    children.push(
      inkRect(
        `${id}-ink`,
        { width: spec.width, height: spec.height },
        spec.shadowFill ?? ink,
        spec.off,
      ),
    );
  }
  children.push(
    rect(`${id}-paper`, {
      width: spec.width,
      height: spec.height,
      fill: spec.fill ?? 'theme.surface',
    }),
  );
  return {
    type: 'group',
    id,
    ...(spec.x === undefined || spec.x === 0 ? {} : { x: spec.x }),
    ...(spec.y === undefined || spec.y === 0 ? {} : { y: spec.y }),
    ...(spec.visible === undefined ? {} : { visible: spec.visible }),
    children,
  };
}

/** A point list with each coordinate to 3 decimals, as the stars of the paper sets are written. */
export function rounded(points: readonly (readonly [number, number])[]): [number, number][] {
  return points.map(([x, y]) => [Number(x.toFixed(3)), Number(y.toFixed(3))]);
}

/** `value` (a number or an expression) moved by `off`; a number stays a number. */
function shifted(value: unknown, off: number): number | string {
  if (value === undefined) return off;
  return typeof value === 'number' ? value + off : `(${String(value)}) + ${off}`;
}

/** How the second ink's copy is moved from the node it copies. */
export type InkMove =
  /** By `translate`: the copy takes up no room in a layout. */
  | 'translate'
  /** By `x` and `y`: a group that hugs its children grows to hold the copy. */
  | 'position';

/**
 * The second ink's copy of `node`: the same node `off` px right and down of it, named `<id>-ink`
 * (or `id`), painted as `paint` says. Draw it before the node.
 */
export function inkCopy(
  node: StyleNode,
  off: number,
  move: InkMove,
  paint: Partial<StyleNode>,
  id = `${String(node.id)}-ink`,
): StyleNode {
  const moved =
    move === 'translate'
      ? { translate: [off, off] as [number, number] }
      : { x: shifted(node.x, off), y: shifted(node.y, off) };
  return { ...node, id, ...paint, ...moved };
}

/** Where a rectangle is and how large: numbers in px, or expressions. */
export interface Box {
  readonly x?: number | string;
  readonly y?: number | string;
  readonly width: number | string;
  readonly height: number | string;
}

/**
 * The second ink's rectangle for the paper rectangle at `box`: the same size, `off` px right and
 * down of it (`off` is one distance or a pair, right then down), in `ink`. It is moved by `x` and
 * `y`, so a group that hugs its children grows to hold it; with `move` `translate` the rectangle
 * stays at `box` and is drawn `off` away, taking up no room. `extra` adds properties such as
 * `visible` or `radius`.
 */
export function inkRect(
  id: string,
  box: Box,
  ink: string,
  off: number | readonly [number, number],
  extra: Omit<Partial<StyleNode>, 'type' | 'id'> = {},
  move: InkMove = 'position',
): StyleNode {
  const [right, down] = typeof off === 'number' ? [off, off] : off;
  const placed =
    move === 'translate'
      ? {
          ...(box.x === undefined ? {} : { x: box.x }),
          ...(box.y === undefined ? {} : { y: box.y }),
          translate: [right, down],
        }
      : { x: shifted(box.x, right), y: shifted(box.y, down) };
  return rect(id, { ...placed, width: box.width, height: box.height, fill: ink, ...extra });
}

/** The second ink's copy of a rectangle (or any filled node): filled with `ink`. */
export function rectInk(
  node: StyleNode,
  ink: string,
  off: number,
  move: InkMove,
  id?: string,
): StyleNode {
  return inkCopy(node, off, move, { fill: ink }, id);
}

/**
 * The second ink's copy of a text on a plate: the text in no colour on a plate of `ink`, with no
 * shadow (the copy is ink, not text on the picture). Draw it before the text, whose own plate
 * stays in its colour.
 */
export function textInk(
  text: StyleNode,
  ink: string,
  off: number,
  move: InkMove,
  id?: string,
): StyleNode {
  const { shadow: _shadow, ...unshadowed } = text;
  return inkCopy(
    unshadowed,
    off,
    move,
    { colour: CLEAR, plate: { ...(text.plate as Record<string, unknown>), fill: ink } },
    id,
  );
}
