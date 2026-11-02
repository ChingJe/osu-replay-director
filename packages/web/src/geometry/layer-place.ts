/**
 * Where a layer of the frame plan is about, and how opaque it is: what the compositor draws a
 * layer by and the studio's monitor picks it by, so that what is picked is what is drawn. A
 * play's picture and a failure effect are the whole frame, turned and scaled about the centre of
 * their clip's rectangle (the playfield's when it has none); a card about the frame's centre.
 */

import type { LayoutRect } from '@ord/core';
import type { Layer } from '@ord/core/edit';

/** The frame in reference pixels: the box of what has none of its own (cards, covers, a play's picture). */
export const REFERENCE_FRAME: Readonly<LayoutRect> = Object.freeze({
  x: 0,
  y: 0,
  width: 1920,
  height: 1080,
});

/** A box's centre. */
export function centreOf(box: Readonly<LayoutRect>): [number, number] {
  return [box.x + box.width / 2, box.y + box.height / 2];
}

/**
 * The box a play-like layer (a play, a failure effect, a cover) turns and scales about: its clip's
 * rectangle, else the playfield's, else the frame.
 */
export function boxOfPlay(
  rect: Readonly<LayoutRect> | null,
  resolvedRects: ReadonlyMap<string, LayoutRect>,
): Readonly<LayoutRect> {
  return rect ?? resolvedRects.get('playfield') ?? REFERENCE_FRAME;
}

/** The card an element follows. */
export type FollowedCard = NonNullable<Extract<Layer, { kind: 'element' }>['card']>;

/**
 * An element layer's opacity as drawn: its placement's, the HUD blend's (a live element's) and the
 * fade of the card it follows (`cardFade` says how much of a card shows).
 */
export function elementOpacity(
  layer: Extract<Layer, { kind: 'element' }>,
  cardFade: (card: FollowedCard) => number,
): number {
  const blend = layer.data.kind === 'live' ? layer.data.hud.opacity : 1;
  const opacity = layer.placement.opacity * blend;
  return layer.card === null ? opacity : opacity * cardFade(layer.card);
}
