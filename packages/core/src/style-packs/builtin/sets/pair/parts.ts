/** Shapes and texts that more than one look draws two plays with. */

import type { StyleNode } from '../../../types.ts';
import { OWN_SPEED } from '../../shared.ts';
import type { SetTokens } from '../token-types.ts';
import { playerMods } from '../vertical/top-parts.ts';

/** The colour of the edge under what stands on the picture without a plate. */
export const EDGE = '#000000';

export const EDGE_WIDTH = 1.5;

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A dark line round `rect`, which has the picture under it. */
export const edgeOf = (id: string, { x, y, width, height }: Rect): StyleNode => ({
  type: 'rect',
  id: `${id}-edge`,
  x: x - EDGE_WIDTH,
  y: y - EDGE_WIDTH,
  width: width + 2 * EDGE_WIDTH,
  height: height + 2 * EDGE_WIDTH,
  stroke: { width: EDGE_WIDTH, colour: EDGE },
  outlineEdge: { auto: true },
});

/** `text` taking up no more height than its capitals, so that it does not stretch a plate. */
export const cap = (text: StyleNode): StyleNode => ({ ...text, textEdge: 'cap' });

export interface ModPlates {
  readonly width: number;
  readonly height: number;
  readonly size: number;
  readonly gap: number;
  readonly radius: number;
  readonly fill: string;
  readonly speed: { readonly lead: number; readonly width: number; readonly plate?: StyleNode };
}

/** A small plate for each mod, and the play's own speed after the mod that sets it. */
export function modPlates(tokens: SetTokens, spec: ModPlates): StyleNode {
  const { width, height, size, gap, radius, fill, speed } = spec;
  return playerMods(tokens, {
    filled: true,
    width,
    height,
    size,
    gap,
    speed,
    weight: 800,
    plate: { type: 'rect', width, height, radius, fill },
  });
}

/** How wide `modPlates` of the play's mods is, px: an expression. */
export const modsRoom = ({ width, gap, speed }: ModPlates): string =>
  `(length(play.modList) ?? 0) * ${width + gap} + (${OWN_SPEED} ? ${speed.lead + speed.width} : 0)`;
