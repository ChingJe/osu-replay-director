/**
 * Where a layer of the frame plan is about, and how opaque it is: what the compositor draws a
 * layer by and the studio's monitor picks it by, so that what is picked is what is drawn. A
 * play's picture and a failure effect are the whole frame, turned and scaled about the centre of
 * their clip's rectangle (the playfield's when it has none); a card about the frame's centre.
 */

import type { LayoutRect } from '@ord/core';
import { clipLayers } from '@ord/core/edit';
import type { ClipLayer, FramePlan, Placement } from '@ord/core/edit';
import { isRest, placedBox } from './affine.ts';

/** The frame in reference pixels: the box of what has none of its own (cards, a play's picture). */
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
 * The box a play-like layer (a play, a failure effect) turns and scales about: its clip's
 * rectangle, else the playfield's, else the frame.
 */
export function boxOfPlay(
  rect: Readonly<LayoutRect> | null,
  resolvedRects: ReadonlyMap<string, LayoutRect>,
): Readonly<LayoutRect> {
  return rect ?? resolvedRects.get('playfield') ?? REFERENCE_FRAME;
}

/**
 * Where a frame's play puts the playfield (a rectangle of the reference frame): the play's box
 * (its clip's rectangle, else the playfield's) moved and scaled as the compositor draws
 * its picture. Of several plays the front one. Null where the layout's playfield is
 * where it is drawn: no play, a play at rest without a rectangle of its own, or no playfield known.
 * A turn and a crop of the play are not drawn by the live player, so they are not in the result.
 */
export function playfieldOfPlan(
  plan: Readonly<FramePlan>,
  resolvedRects: ReadonlyMap<string, LayoutRect>,
): LayoutRect | null {
  let front: Extract<ClipLayer, { kind: 'play' }> | null = null;
  for (const layer of clipLayers(plan.layers)) if (layer.kind === 'play') front = layer;
  if (front === null) return null;
  return playfieldOfPlacement(front.placement, resolvedRects);
}

/** Where a play or a failure effect with `placement` puts the playfield; null as `playfieldOfPlan`. */
export function playfieldOfPlacement(
  placement: Readonly<Placement>,
  resolvedRects: ReadonlyMap<string, LayoutRect>,
): LayoutRect | null {
  const box = placement.rect ?? resolvedRects.get('playfield');
  if (box === undefined || (placement.rect === null && isRest(placement))) return null;
  return placedBox(box, placement).rect;
}
