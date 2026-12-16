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
