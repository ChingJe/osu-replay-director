/**
 * Where a layer of the frame plan is about, and how opaque it is: what the compositor draws a
 * layer by and the studio's monitor picks it by, so that what is picked is what is drawn. A
 * play's picture and a failure effect are the whole frame, turned and scaled about the centre of
 * their clip's rectangle (the playfield's when it has none); a card about the frame's centre.
 */

import type { LayoutRect } from '@ord/core';
import type { FramePlan, Layer } from '@ord/core/edit';
import { isRest, placedBox } from './affine.ts';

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

/**
 * Where a frame's play puts the playfield (a rectangle of the reference frame): the play's box
 * (its clip's rectangle, else the playfield's) moved, scaled and grouped as the compositor draws
 * its picture. Of two plays (a crossfade) the front one. Null where the layout's playfield is
 * where it is drawn: no play, a play at rest without a rectangle of its own, or no playfield known.
 * A turn and a crop of the play are not drawn by the live player, so they are not in the result.
 */
export function playfieldOfPlan(
  plan: Readonly<FramePlan>,
  resolvedRects: ReadonlyMap<string, LayoutRect>,
): LayoutRect | null {
  let front: Extract<Layer, { kind: 'play' }> | null = null;
  for (const layer of plan.layers) if (layer.kind === 'play') front = layer;
  if (front === null) return null;
  const { placement } = front;
  const box = placement.rect ?? resolvedRects.get('playfield');
  if (box === undefined || (placement.rect === null && isRest(placement))) return null;
  return placedBox(box, placement).rect;
}
