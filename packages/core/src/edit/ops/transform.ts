/**
 * The edits of a clip's transform that are not a value at a time: putting it back to its type's
 * default place (`resetTransform`), the size of an element's box (`setSize`, and the size drag of
 * the monitor), and an element's anchor (`setAnchor`). The box size and the anchor are static:
 * they have no keyframes.
 */

import type { LayoutRect } from '../../layout/resolution.ts';
import { ANCHORS, LAYOUT_RECT_LIMITS } from '../../layout/resolution.ts';
import type { Anchor } from '../../layout/resolution.ts';
import type { ElementClip, Vec2 } from '../edit-timeline.ts';
import { restingTransform } from '../element-tracks.ts';
import { boxOf } from './drawn-box.ts';
import { clipName, listed, placeOf, quoted, refuse, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';

/** The smallest a box is made by an edit (reference pixels): a box of a pixel is not a thing to hold. */
export const MIN_BOX_SIDE = 8;

/** What a step is called after the clips it changes: the clip's name, or the count. */
function subject(draft: Draft, ids: readonly string[]): string {
  return ids.length === 1 ? clipName(placeOf(draft, ids[0]!).clip) : `${ids.length} clips`;
}

/**
 * Puts the transform of every listed clip that has one back to its default place: the box of its
 * style (`rect` null), no offset, 100 %, not turned, opaque, not cropped, no keyframes, and for an
 * element the automatic anchor. Clips with no transform (sounds) are left alone.
 */
export function resetTransform(
  draft: Draft,
  edit: Extract<TimelineEdit, { op: 'resetTransform' }>,
): Outcome {
  const ids = listed(draft, edit.clips);
  const own = ids.filter((id) => 'transform' in placeOf(draft, id).clip);
  if (own.length === 0) refuse('Nothing selected has a transform to reset');
  for (const id of own) {
    const { clip } = touch(draft, id);
    if (!('transform' in clip)) continue;
    clip.transform = restingTransform();
    if (clip.kind === 'element') clip.anchor = 'auto';
  }
  return { label: `Reset transform of ${subject(draft, own)}`, select: own };
}

/** The element clip `id`; refuses any other clip (only elements have a box of their own to size). */
function elementOf(draft: Draft, id: string): ElementClip {
  const { clip } = touch(draft, id);
  if (clip.kind !== 'element') refuse(`${quoted(clip)} has no box to size`);
  return clip;
}

/**
 * Gives `clip` a rectangle of `width` × `height` (kept within the limits) at the corner of `from`,
 * the box it had: its own rectangle, or the one drawn when it had none.
 */
function sizeBox(clip: ElementClip, from: LayoutRect, width: number, height: number): void {
  const { size } = LAYOUT_RECT_LIMITS;
  const w = Math.min(size.max, Math.max(MIN_BOX_SIDE, width));
  const h = Math.min(size.max, Math.max(MIN_BOX_SIDE, height));
  clip.transform.rect = { x: from.x, y: from.y, width: round(w), height: round(h) };
}

const round = (value: number): number => Math.round(value * 100) / 100;

/**
 * The size an element's box gets when `request` asks for a width, a height or both. A clip that
 * keeps its proportions (a skin's style, a type sized uniformly) takes the width, else the
 * height, and the other side follows; others take what is asked and keep the side not asked.
 */
function sizeAsked(
  from: Readonly<LayoutRect>,
  keepsAspect: boolean,
  request: { width?: number; height?: number },
): [number, number] {
  const { width, height } = request;
  if (width === undefined && height === undefined) refuse('Give a width or a height');
  for (const side of [width, height]) {
    if (side !== undefined && !(Number.isFinite(side) && side > 0)) refuse('A size must be positive');
  }
  if (!keepsAspect) return [width ?? from.width, height ?? from.height];
  if (width !== undefined) return [width, (from.height * width) / from.width];
  return [(from.width * height!) / from.height, height!];
}

/** Sets the width and/or height of the box of an element clip (no keyframe; the box starts from the drawn one). */
export function setSize(draft: Draft, edit: Extract<TimelineEdit, { op: 'setSize' }>): Outcome {
  const clip = elementOf(draft, edit.clip);
  const from = boxOf(draft, clip);
  const keep = draft.ctx.keepsAspect(clip.type, clip.styleId);
  const [width, height] = sizeAsked(from, keep, edit);
  sizeBox(clip, from, width, height);
  return { label: `Size of ${clipName(clip)}`, select: [clip.id] };
}

/**
 * The size dragging the box's bottom-right corner by `delta` (reference pixels along the box's own
 * sides, from the box the drag began on) gives; proportions are kept by taking the move along the
 * box's diagonal.
 */
export function sizeDragged(
  from: Readonly<LayoutRect>,
  keepsAspect: boolean,
  delta: Vec2,
): [number, number] {
  if (!keepsAspect) return [from.width + delta[0], from.height + delta[1]];
  const along =
    ((from.width + delta[0]) * from.width + (from.height + delta[1]) * from.height) /
    (from.width * from.width + from.height * from.height);
  const factor = Math.max(along, MIN_BOX_SIDE / Math.min(from.width, from.height));
  return [from.width * factor, from.height * factor];
}

/** Drags the size of one element clip (the drag's `delta` counts from the box the clip had before it). */
export function sizeClip(draft: Draft, clip: ElementClip, delta: Vec2): void {
  const from = boxOf(draft, clip);
  const keep = draft.ctx.keepsAspect(clip.type, clip.styleId);
  const [width, height] = sizeDragged(from, keep, delta);
  sizeBox(clip, from, width, height);
}

/** Sets the anchor of element clips (how the box keeps its place in an output that is not 16:9). */
export function setAnchor(draft: Draft, edit: Extract<TimelineEdit, { op: 'setAnchor' }>): Outcome {
  if (!ANCHORS.includes(edit.anchor as Anchor)) refuse(`${edit.anchor} is not an anchor`);
  const ids = listed(draft, edit.clips);
  for (const id of ids) elementOf(draft, id).anchor = edit.anchor;
  return { label: `Anchor of ${subject(draft, ids)}`, select: ids };
}
