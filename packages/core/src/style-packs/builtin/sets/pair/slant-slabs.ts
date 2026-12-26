/** The leaning slabs of Arcade with their hard shadows, and the writing on them. */

import { onChip } from '../../shared.ts';
import type { StyleNode } from '../../../types.ts';
import { setText, slantedPlate } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import { onBaseline } from '../vertical/geometry.ts';
import { EDGE, cap } from './parts.ts';
import type { Rect } from './parts.ts';

export const ACCENT = 'theme.accent';
export const SURFACE = 'theme.surface';
/** How far right and down the hard shadow of a slab is. */
export const SHADOW = 6;
export const WEIGHT = 900;
/** The letters of the shadow of a slab: the slab alone is seen. */
export const UNSEEN = `alpha(${EDGE}, 0)`;
/** The smallest a text of a video watched on a phone is drawn, px. */
export const SMALLEST = 28;

export interface Words {
  readonly id: string;
  readonly text: string;
  readonly x?: number | string;
  readonly y: number | string;
  readonly size: number | string;
  readonly weight?: number;
  readonly align?: 'center';
  readonly colour?: string;
}

/** A writing on a slab or a disc, which has no shadow of its own. */
export const words = (tokens: SetTokens, spec: Words): StyleNode =>
  flat(cap(onBaseline(setText(tokens, { weight: WEIGHT, ...spec }))));

/** `text` without the hard shadow of the set. */
export const flat = ({ shadow: _, ...text }: Record<string, unknown>): StyleNode =>
  text as StyleNode;

/** A slab that leans to the right. */
export const leaning = (
  tokens: SetTokens,
  id: string,
  { x, y, width, height }: Rect,
  look: { readonly lean: number; readonly fill: string },
): StyleNode => ({
  ...slantedPlate(tokens, { id, side: 'left', width, height, ...look }),
  x,
  y,
});

/** A slab with its shadow under it. */
export const slab = (
  tokens: SetTokens,
  id: string,
  rect: Rect,
  look: { readonly lean: number; readonly fill: string; readonly shadow: string },
): StyleNode[] => [
  leaning(
    tokens,
    `${id}-shadow`,
    { ...rect, x: rect.x + SHADOW, y: rect.y + SHADOW },
    { lean: look.lean, fill: look.shadow },
  ),
  leaning(tokens, id, rect, look),
];

export interface Plate {
  /** Left and right of the text, px. */
  readonly pad: number;
  readonly height: number;
  readonly lean: number;
  readonly fill: string;
}

/** `text` on a slab as wide as it. */
export const onSlab = (text: StyleNode, { pad, height, lean, fill }: Plate): StyleNode =>
  onChip({ ...flat(text), plate: { fill, padding: [pad, 0], height, slant: lean } });

/** The shadow of the slab of `text`: the same slab again, under it. */
export const slabShadow = (
  text: StyleNode,
  plate: Plate,
  at: { x: number | string; y: number },
): StyleNode =>
  onSlab(
    { ...text, id: `${String(text.id)}-shadow`, colour: UNSEEN, ...at },
    { ...plate, fill: EDGE },
  );

/** A text on its own slab that takes the room of the slab in a row. */
export const slabbed = (id: string, text: StyleNode, plate: Plate): StyleNode => ({
  type: 'group',
  id,
  hug: true,
  height: plate.height,
  padding: [0, plate.pad, 0, plate.pad],
  children: [onSlab({ ...text, x: plate.pad }, plate)],
});
