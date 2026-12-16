/**
 * What the paper sets draw with: a plate of paper with the second ink slipped `off` px beside it
 * (a rectangle of the second ink under a rectangle of the paper), and the text and rectangles
 * that go with it. A set that has no paper palette cannot draw these.
 */

import type { StyleNode } from '../../types.ts';
import { setLabel, setText } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { PaperPalette } from './paper-token-types.ts';

/** The paper palette of the set; a set that has none cannot draw a paper plate. */
export function paperPalette(tokens: SetTokens): PaperPalette {
  const { paper } = tokens.palette;
  if (paper === undefined) throw new Error(`The ${tokens.id} set has no paper to draw on`);
  return paper;
}

/** A rectangle node. */
export function rect(id: string, props: Omit<StyleNode, 'type' | 'id'>): StyleNode {
  return { type: 'rect', id, ...props };
}

/**
 * A plate of paper: the second ink `off` px right of it and below it, the paper in `fill` on top.
 * The two rectangles are named `<id>-ink` and `<id>-paper` (a node's id is unique in a pack);
 * `flat` leaves the second ink out.
 */
export function paperPlate(
  tokens: SetTokens,
  id: string,
  spec: {
    readonly x?: number | string;
    readonly y?: number | string;
    readonly width: number | string;
    readonly height: number | string;
    readonly fill?: string;
    readonly off: number;
    readonly visible?: string;
    readonly flat?: boolean;
    readonly shadowFill?: string;
  },
): StyleNode {
  const { secondInk } = paperPalette(tokens);
  const children: StyleNode[] = [];
  if (spec.flat !== true) {
    children.push(
      rect(`${id}-ink`, {
        x: spec.off,
        y: spec.off,
        width: spec.width,
        height: spec.height,
        fill: spec.shadowFill ?? secondInk,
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

/** A number of a paper set: its numbers' font and weight, in the text colour unless `colour`. */
export function paperNumber(
  tokens: SetTokens,
  spec: Omit<Parameters<typeof setText>[1], 'weight' | 'shadow'> & { readonly weight?: number },
): StyleNode {
  return setText(tokens, { ...spec, weight: spec.weight ?? tokens.numberWeight, shadow: false });
}

/** A small label of a paper set, `size` px high, in the muted colour unless `colour`. */
export function paperLabel(
  tokens: SetTokens,
  size: number,
  spec: Omit<Parameters<typeof setLabel>[1], 'size'>,
): StyleNode {
  return setLabel(tokens, { ...spec, size });
}

/** A point list with each coordinate to 3 decimals, as the stars of the paper sets are written. */
export function rounded(points: readonly (readonly [number, number])[]): [number, number][] {
  return points.map(([x, y]) => [Number(x.toFixed(3)), Number(y.toFixed(3))]);
}

/**
 * A chip of paper that fits what is written on it: a group that hugs its `children`, with the
 * second ink's rectangle `off` px right and below the paper's (both as large as the group) and a
 * strut that holds the chip `height` high.
 */
export function paperChip(
  tokens: SetTokens,
  id: string,
  spec: {
    readonly height: number;
    readonly padX: number;
    readonly off: number;
    readonly children: readonly StyleNode[];
    readonly fill?: string;
    readonly visible?: string;
    readonly y?: number;
  },
): StyleNode {
  const { secondInk } = paperPalette(tokens);
  return {
    type: 'group',
    id,
    hug: true,
    padding: [0, spec.padX, 0, spec.padX],
    ...(spec.visible === undefined ? {} : { visible: spec.visible }),
    ...(spec.y === undefined ? {} : { y: spec.y }),
    children: [
      rect(`${id}-ink`, {
        x: spec.off,
        y: spec.off,
        width: '100%',
        height: '100%',
        fill: secondInk,
      }),
      rect(`${id}-paper`, { width: '100%', height: '100%', fill: spec.fill ?? 'theme.surface' }),
      rect(`${id}-strut`, { width: 0, height: spec.height }),
      ...spec.children,
    ],
  };
}
