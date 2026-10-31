/**
 * Dragging clips on the monitor: the picture moves (or scales) by what the pointer did, and each
 * clip changes its own position and scale to show it.
 *
 * This is the simple version: it is exact for clips that are outside a group or whose group does
 * not move, scale or turn its members, and refuses clips in other groups (their pivot moves with
 * the members, which needs the exact inverse). The exact version replaces this module's function
 * with the same signature.
 */

import { TIME_EPSILON } from '../clips.ts';
import type { LayoutRect } from '../../layout/resolution.ts';
import type { Animated, Group, Vec2 } from '../edit-timeline.ts';
import { staticBox } from '../groups.ts';
import { numberAt, vec2At } from '../keyframes.ts';
import { TRANSFORM_LIMITS } from '../limits.ts';
import { writeValue } from './keys.ts';
import {
  endOf,
  findGroup,
  isLocked,
  listed,
  placeOf,
  quoted,
  refuse,
  snap,
  touch,
} from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';

/** Whether a group leaves its members' positions, sizes and angles as they are. */
function movesNothing(group: Readonly<Group>): boolean {
  if (group.kind !== 'video') return true;
  const { position, scale, rotation } = group.adjust;
  const still = <T>(a: Animated<T>, value: T): boolean =>
    a.keys.length === 0 && JSON.stringify(a.value) === JSON.stringify(value);
  return still(position, [0, 0]) && still(scale, 1) && still(rotation, 0);
}

export function monitorDrag(
  draft: Draft,
  edit: Extract<TimelineEdit, { op: 'monitorDrag' }>,
): Outcome {
  const ids = listed(draft, edit.clips);
  const free = ids.filter((id) => !isLocked(draft.tl, placeOf(draft, id).track));
  if (free.length === 0)
    refuse(`${quoted(draft, placeOf(draft, ids[0]!).clip)} is on a locked track`);
  const at = snap(draft, edit.at);
  for (const id of free) {
    const { clip, track } = touch(draft, id, 'own');
    if (clip.kind === 'gameplayAudio' || !('transform' in clip))
      refuse(`${quoted(draft, clip)} is not on the picture`);
    if (
      track.kind === 'video' &&
      track.group !== null &&
      !movesNothing(findGroup(draft, track.group))
    ) {
      refuse(
        'Dragging a clip in a group that moves, scales or turns its members is not available yet',
      );
    }
    if (at < clip.start - TIME_EPSILON || at > endOf(draft, clip) + TIME_EPSILON) {
      refuse(`Move the playhead onto ${quoted(draft, clip)} to drag it`);
    }
    const rel = at - clip.start;
    const { position, scale } = clip.transform;
    const here: Vec2 = vec2At(position, rel);
    if (edit.drag.kind === 'move') {
      writeValue(position, rel, [here[0] + edit.drag.delta[0], here[1] + edit.drag.delta[1]]);
      continue;
    }
    const { factor, anchor } = edit.drag;
    const next = numberAt(scale, rel) * factor;
    if (!(next >= TRANSFORM_LIMITS.scale.min && next <= TRANSFORM_LIMITS.scale.max)) {
      refuse('That would scale it out of range');
    }
    let box: LayoutRect;
    try {
      box = staticBox(clip, draft.ctx.resolvedRects);
    } catch {
      refuse(`${quoted(draft, clip)} has no place on the picture to scale from`);
    }
    // The centre goes to anchor + factor × (centre − anchor): the position moves by the difference.
    const cx = box.x + box.width / 2 + here[0];
    const cy = box.y + box.height / 2 + here[1];
    writeValue(position, rel, [
      here[0] + (factor - 1) * (cx - anchor[0]),
      here[1] + (factor - 1) * (cy - anchor[1]),
    ]);
    writeValue(scale, rel, next);
  }
  return {
    label: `${edit.drag.kind === 'move' ? 'Move' : 'Scale'} ${free.length === 1 ? quoted(draft, placeOf(draft, free[0]!).clip) : `${free.length} clips`} on the picture`,
    select: free,
  };
}
