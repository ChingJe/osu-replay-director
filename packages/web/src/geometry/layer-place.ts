/**
 * Where a layer of the frame plan is about, and how opaque it is: what the compositor draws a
 * layer by and the studio's monitor picks it by, so that what is picked is what is drawn. A
 * play's picture and a failure effect are the whole frame, turned and scaled about the centre of
 * their clip's rectangle (the playfield's when it has none); a card about the frame's centre; a
 * background or a storyboard is in its clip's rectangle (the whole frame when it has none).
 * Boxes are in the pixels of the video's reference frame.
 */

import type { LayoutRect } from '@ord/core';
import type { Placement } from '@ord/core/edit';
import { isRest, placedBox } from './affine.ts';

/** A box's centre. */
export function centreOf(box: Readonly<LayoutRect>): [number, number] {
  return [box.x + box.width / 2, box.y + box.height / 2];
}

/**
 * The box a play-like layer (a play, a failure effect) turns and scales about: its clip's
 * rectangle, else the playfield's, else the whole `frame` (the reference frame).
 */
export function boxOfPlay(
  rect: Readonly<LayoutRect> | null,
  resolvedRects: ReadonlyMap<string, LayoutRect>,
  frame: Readonly<LayoutRect>,
): Readonly<LayoutRect> {
  return rect ?? resolvedRects.get('playfield') ?? frame;
}

/** The box a background or a storyboard is drawn in and cut to: its clip's rectangle, else the whole `frame`. */
export function boxOfPicture(
  rect: Readonly<LayoutRect> | null,
  frame: Readonly<LayoutRect>,
): Readonly<LayoutRect> {
  return rect ?? frame;
}

/**
 * Where a play, or the failure effect that draws it, with `placement` puts the playfield (a
 * rectangle of the reference frame): its box (the clip's rectangle, else the playfield's) moved and
 * scaled as the compositor draws its picture. Null where the layout's playfield is where it is
 * drawn: at rest without a rectangle of its own, or no playfield known. A turn and a crop are not
 * drawn by the live player, so they are not in the result.
 */
export function playfieldOf(
  placement: Readonly<Placement>,
  resolvedRects: ReadonlyMap<string, LayoutRect>,
): LayoutRect | null {
  const box = placement.rect ?? resolvedRects.get('playfield');
  if (box === undefined || (placement.rect === null && isRest(placement))) return null;
  return placedBox(box, placement).rect;
}
