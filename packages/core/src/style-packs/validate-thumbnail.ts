/**
 * Checks what only the pack of a thumbnail has: a box that is the whole 1280 × 720 picture,
 * placed at its corner, and no keyframes (a thumbnail is a still picture: it has no clock, so
 * nothing in it animates; its nodes' `animations` and the expressions that read the play's
 * time or events are refused where they are written).
 */

import { isPlainObject } from '../field-checks.ts';
import { THUMBNAIL_FRAME } from '../thumbnail/design.ts';
import { isThumbnailType } from './catalogue.ts';
import type { PackContext } from './pack-context.ts';

/** Checks the box, place and keyframes of a thumbnail's pack; other packs are not looked at. */
export function checkThumbnail(context: PackContext, json: Record<string, unknown>): void {
  if (!isThumbnailType(context.elementType)) return;
  const { box, place, keyframes } = json;
  if (
    isPlainObject(box) &&
    (box.width !== THUMBNAIL_FRAME.width ||
      box.height !== THUMBNAIL_FRAME.height ||
      (box.resize !== undefined && box.resize !== 'scale'))
  ) {
    context.report(
      'box',
      `must be ${THUMBNAIL_FRAME.width} × ${THUMBNAIL_FRAME.height} and scale, the whole picture at its natural size`,
    );
  }
  if (isPlainObject(place) && (place.x !== 0 || place.y !== 0)) {
    context.report('place', 'must be { x: 0, y: 0 } for a thumbnail');
  }
  if (keyframes !== undefined) {
    context.report('keyframes', 'a thumbnail is a still picture: it has no keyframes');
  }
}
