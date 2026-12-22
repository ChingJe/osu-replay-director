/**
 * Where the HUD puts an element of the layout in the output frame: the transform of the
 * container that holds what the element draws. Pure arithmetic, so that the same layout places
 * an element the same in the preview and in every export, at any output size.
 *
 * Rectangles of the layout are in pixels of the reference frame; an output frame
 * shows them scaled by its height and placed by their anchor (core's `toFrameRect`). An element
 * is placed in one of two ways:
 *
 * - **In its box** (`placeInBox`, style packs and the user's picture): it draws at its natural
 *   size in reference pixels from its top left corner, and is scaled to its rectangle. A type
 *   the editor sizes uniformly keeps its proportions (the smaller of the two ratios, centred
 *   in the rectangle); one sized freely is stretched to it.
 * - **Where it places itself** (`placeAnchored`, the skin's elements and the countdown): it
 *   draws in the frame where the skin puts it. Without a rectangle it stays there. With one,
 *   its natural box is scaled by the rectangle's height (its width follows the skin, so a skin
 *   with wider digits neither squeezes nor pushes it off the frame) and the point of it that
 *   stays put (the score's top right corner…) goes to the same point of the rectangle.
 *
 * Either way the element is then turned by its rotation (degrees clockwise) about the centre of
 * its rectangle. An element not turned and at its natural size gets exactly the transform it had
 * before layouts (the same numbers, not merely equal ones), so that default layouts draw the same
 * pixels.
 */

import { referenceScale, toFrameRect } from '@ord/core';
import type { Anchor, LayoutRect } from '@ord/core';
import type { SkinBox } from './element.ts';

/** A container's transform: `position + rotate(scale × (point − pivot))`. */
export interface Placement {
  readonly x: number;
  readonly y: number;
  readonly pivotX: number;
  readonly pivotY: number;
  readonly scaleX: number;
  readonly scaleY: number;
  /** Radians clockwise. */
  readonly rotation: number;
  /**
   * How much larger than at its natural size the element is drawn (the larger of the two
   * ratios), for rasterised text to stay sharp.
   */
  readonly contentScale: number;
}

/** No transform: the element stays where it draws itself. */
export const IDENTITY_PLACEMENT: Placement = Object.freeze({
  x: 0,
  y: 0,
  pivotX: 0,
  pivotY: 0,
  scaleX: 1,
  scaleY: 1,
  rotation: 0,
  contentScale: 1,
});

/** The frame and the element's rectangle, rotation and anchor. */
export interface PlacementInput {
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly rect: LayoutRect;
  readonly anchor: Anchor;
  /** Degrees clockwise. */
  readonly rotation: number;
}

/**
 * `placement` turned by `degrees` clockwise about `centre`: the position moves about the centre,
 * so that every point of the element turns about it.
 */
function rotated(
  placement: Omit<Placement, 'rotation'>,
  degrees: number,
  centre: { x: number; y: number },
): Placement {
  if (degrees === 0) return { ...placement, rotation: 0 };
  const rotation = (degrees * Math.PI) / 180;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const dx = placement.x - centre.x;
  const dy = placement.y - centre.y;
  return {
    ...placement,
    x: centre.x + cos * dx - sin * dy,
    y: centre.y + sin * dx + cos * dy,
    rotation,
  };
}

/**
 * The placement of an element drawn at `natural` size (reference pixels) in the box `rect` of
 * the input, `uniform` keeping its proportions (see the module's notes).
 */
export function placeInBox(
  input: PlacementInput,
  natural: { readonly width: number; readonly height: number },
  uniform: boolean,
): Placement {
  const { rect } = input;
  const { frameWidth, frameHeight } = input;
  const frame = toFrameRect(rect, frameWidth, frameHeight, input.anchor);
  const scale = referenceScale({ width: frameWidth, height: frameHeight });
  let ratioX = rect.width / natural.width;
  let ratioY = rect.height / natural.height;
  if (uniform) {
    ratioX = Math.min(ratioX, ratioY);
    ratioY = ratioX;
  }
  const scaleX = scale * ratioX;
  const scaleY = scale * ratioY;
  // Centred in the box when the proportions leave room (none at the natural size).
  const x = frame.x + (frame.width - natural.width * scaleX) / 2;
  const y = frame.y + (frame.height - natural.height * scaleY) / 2;
  return rotated(
    {
      x,
      y,
      pivotX: 0,
      pivotY: 0,
      scaleX,
      scaleY,
      contentScale: Math.max(ratioX, ratioY),
    },
    input.rotation,
    { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 },
  );
}

/**
 * The placement of an element that places itself (see the module's notes): `box` is where it
 * draws in skin pixels, `skinScale` the frame pixels per skin pixel.
 */
export function placeAnchored(input: PlacementInput, box: SkinBox, skinScale: number): Placement {
  const frame = toFrameRect(input.rect, input.frameWidth, input.frameHeight, input.anchor);
  const naturalHeight = box.height * skinScale;
  const ratio = naturalHeight > 0 ? frame.height / naturalHeight : 1;
  return rotated(
    {
      x: frame.x + box.alignX * frame.width,
      y: frame.y + box.alignY * frame.height,
      pivotX: (box.x + box.alignX * box.width) * skinScale,
      pivotY: (box.y + box.alignY * box.height) * skinScale,
      scaleX: ratio,
      scaleY: ratio,
      contentScale: ratio,
    },
    input.rotation,
    { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 },
  );
}
