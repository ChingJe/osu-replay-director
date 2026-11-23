/**
 * Dragging clips on the monitor: the picture moves (or scales) by what the pointer did, and each
 * clip changes its own position and scale to show it.
 */

import type { LayoutRect } from '../../layout/resolution.ts';
import { REFERENCE_FRAME } from '../../layout/resolution.ts';
import { TIME_EPSILON } from '../clips.ts';
import type { Vec2, VideoClip } from '../edit-timeline.ts';
import { elementLookKey } from '../element-look.ts';
import { numberAt, vec2At } from '../keyframes.ts';
import { TRANSFORM_LIMITS } from '../limits.ts';
import { endOf, listed, placeOf, quoted, refuse, snap, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import { writeValue } from './keys.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';

type Drag = Extract<TimelineEdit, { op: 'monitorDrag' }>['drag'];

/** A clip being dragged, with the time in it the drag happens at. */
interface Dragged {
  clip: VideoClip;
  /** Time in the clip. */
  rel: number;
}

/** The scale a drag gives a clip; refuses one out of range. */
function scaledTo(clip: Readonly<VideoClip>, rel: number, drag: Drag): number {
  const now = numberAt(clip.transform.scale, rel);
  if (drag.kind === 'move') return now;
  const next = now * drag.factor;
  if (!(next >= TRANSFORM_LIMITS.scale.min && next <= TRANSFORM_LIMITS.scale.max)) {
    refuse('That would scale it out of range');
  }
  return next;
}

/**
 * A clip's box before its own transform: its `rect`, or the one drawn when that is null (cards,
 * failure effects and backgrounds fill the frame); refuses when the picture has no place for it.
 */
function boxOf(draft: Draft, clip: Readonly<VideoClip>): LayoutRect {
  if (clip.transform.rect !== null) return clip.transform.rect;
  if (clip.kind === 'scene' || clip.kind === 'fail' || clip.kind === 'background') {
    return REFERENCE_FRAME_RECT;
  }
  const rect = draft.ctx.resolvedRects.get(
    clip.kind === 'element' ? elementLookKey(clip) : 'playfield',
  );
  if (rect === undefined) refuse(`${quoted(draft, clip)} has no place on the picture to drag from`);
  return rect;
}

/** The frame of the reference picture: the box of cards and failure effects. */
const REFERENCE_FRAME_RECT: Readonly<LayoutRect> = Object.freeze({
  x: 0,
  y: 0,
  width: REFERENCE_FRAME.width,
  height: REFERENCE_FRAME.height,
});

/**
 * The point a clip's own scale and turn hold still, as the compositor draws it: the centre of its
 * box, except for a failure effect without a rectangle, which it draws about the playfield's
 * centre.
 */
function aboutOf(draft: Draft, clip: Readonly<VideoClip>): Vec2 {
  const box = boxOf(draft, clip);
  const playfield = draft.ctx.resolvedRects.get('playfield');
  const rect = clip.kind === 'fail' && clip.transform.rect === null ? playfield : undefined;
  const at = rect ?? box;
  return [at.x + at.width / 2, at.y + at.height / 2];
}

/** Drags a clip by the pointer's move or scale. */
function dragClip(draft: Draft, { clip, rel }: Dragged, drag: Drag): void {
  const { position, scale } = clip.transform;
  const here: Vec2 = vec2At(position, rel);
  if (drag.kind === 'move') {
    writeValue(position, rel, [here[0] + drag.delta[0], here[1] + drag.delta[1]]);
    return;
  }
  const { factor, anchor } = drag;
  const next = scaledTo(clip, rel, drag);
  const about = aboutOf(draft, clip);
  // The point it holds still goes to anchor + factor × (it − anchor): the position moves by the
  // difference.
  const cx = about[0] + here[0];
  const cy = about[1] + here[1];
  writeValue(position, rel, [
    here[0] + (factor - 1) * (cx - anchor[0]),
    here[1] + (factor - 1) * (cy - anchor[1]),
  ]);
  writeValue(scale, rel, next);
}

export function monitorDrag(
  draft: Draft,
  edit: Extract<TimelineEdit, { op: 'monitorDrag' }>,
): Outcome {
  const ids = listed(draft, edit.clips);
  const free = ids.filter((id) => !placeOf(draft, id).track.locked);
  if (free.length === 0)
    refuse(`${quoted(draft, placeOf(draft, ids[0]!).clip)} is on a locked track`);
  const at = snap(draft, edit.at);
  const dragged: Dragged[] = [];
  for (const id of free) {
    const { clip, track } = touch(draft, id, 'own');
    if (clip.kind === 'gameplayAudio' || !('transform' in clip) || track.kind !== 'video')
      refuse(`${quoted(draft, clip)} is not on the picture`);
    if (at < clip.start - TIME_EPSILON || at > endOf(draft, clip) + TIME_EPSILON) {
      refuse(`Move the playhead onto ${quoted(draft, clip)} to drag it`);
    }
    dragged.push({ clip, rel: at - clip.start });
  }
  for (const entry of dragged) dragClip(draft, entry, edit.drag);
  const what =
    free.length === 1 ? quoted(draft, placeOf(draft, free[0]!).clip) : `${free.length} clips`;
  return {
    label: `${edit.drag.kind === 'move' ? 'Move' : 'Scale'} ${what} on the picture`,
    select: free,
  };
}
