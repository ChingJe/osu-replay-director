/**
 * What the paper looks draw with, for the HUD sets, the cards and the thumbnail alike: a plate of
 * paper with the second ink slipped `off` px beside it, and the rectangle the pieces are made of.
 * A look that has no second ink never calls these.
 */

import type { StyleNode } from '../types.ts';

/** A rectangle node. */
export function rect(id: string, props: Omit<StyleNode, 'type' | 'id'>): StyleNode {
  return { type: 'rect', id, ...props };
}

/** What a plate of paper is drawn from. */
export interface PlateSpec {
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
export function plate(ink: string, id: string, spec: PlateSpec): StyleNode {
  const children: StyleNode[] = [];
  if (spec.flat !== true) {
    children.push(
      rect(`${id}-ink`, {
        x: spec.off,
        y: spec.off,
        width: spec.width,
        height: spec.height,
        fill: spec.shadowFill ?? ink,
      }),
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

/** A node that draws nothing: the colour of the second ink's copy of a text whose plate is the ink. */
export const CLEAR = 'alpha(#000000, 0)';

/** `value` (a number or an expression) moved by `off` as an expression; a number stays a number. */
export function movedBy(value: number | string, off: number): number | string {
  return typeof value === 'number' ? value + off : `(${value}) + ${off}`;
}

/** `value` moved by `off` as an expression, even when it is a number. */
export function movedExpression(value: number | string, off: number): string {
  return `(${value}) + ${off}`;
}

/**
 * A text on a plate of paper, with the second ink's copy of the plate slipped `off` px right and
 * down of it: the copy is the same text in no colour on a plate of `ink`, placed before it. The
 * text itself has no shadow (the plate stands in its place); the copy keeps the text's own.
 */
export function textOnPaper(
  text: StyleNode,
  spec: {
    readonly ink: string;
    readonly off: number;
    /** The plate under the text: its fill, padding and corner. */
    readonly plate: Readonly<Record<string, unknown>>;
    /** The text's colour when it is not the one it was built with. */
    readonly colour?: string;
  },
): StyleNode[] {
  const plated: StyleNode = {
    ...text,
    ...(spec.colour === undefined ? {} : { colour: spec.colour }),
    plate: spec.plate,
  };
  const twin: StyleNode = {
    ...plated,
    id: `${String(text.id)}-ink`,
    colour: CLEAR,
    plate: { ...spec.plate, fill: spec.ink },
    x: movedBy(text.x as number | string, spec.off),
    y: movedExpression(text.y as number | string, spec.off),
  };
  const { shadow: _shadow, ...plain } = plated;
  return [twin, plain];
}
