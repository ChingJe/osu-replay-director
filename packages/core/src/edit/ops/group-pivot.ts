/**
 * Setting a video group's pivot. The pivot is the point the group's scale and turn hold still;
 * moving it would move the members, so the group's position is changed by the amount that keeps
 * the picture of one chosen frame as it was.
 */

import { firstProblem } from '../../field-checks.ts';
import { checkVec2 } from '../check-clips.ts';
import type { Vec2, VideoGroup } from '../edit-timeline.ts';
import { groupPivot } from '../groups.ts';
import { numberAt } from '../keyframes.ts';
import { findGroup, refuse, snap } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import { PivotSampler } from './group-members.ts';
import { isIdentityTurn, lessTurned, turnOf } from './similarity.ts';
import type { TimelineEdit } from './timeline-edit.ts';

type PivotEdit = Extract<TimelineEdit, { op: 'groupPivot' }>;

/** The group's pivot at `t`; a member whose box has no place on the picture is a refusal. */
function pivotAt(draft: Draft, group: Readonly<VideoGroup>, t: number): Vec2 {
  try {
    return groupPivot(draft.tl, group.id, t, draft.ctx.resolvedRects, draft.ctx.frameMs);
  } catch (error) {
    if (error instanceof RangeError)
      refuse(`‘${group.name}’ has a member with no place on the picture`);
    throw error;
  }
}

/** Whether the group has a member on the picture at `t` (a disabled group has none). */
function hasMembers(draft: Draft, group: Readonly<VideoGroup>, t: number): boolean {
  if (group.disabled) return false;
  const tracks = draft.tl.video.filter((track) => track.group === group.id);
  const sampler = new PivotSampler(
    tracks,
    null,
    draft.tl.clockRate,
    draft.ctx.frameMs,
    draft.ctx.resolvedRects,
  );
  return sampler.membersAt(t).length > 0;
}

/**
 * Sets the pivot of a video group (`null`: auto) and compensates its position.
 *
 * A point `q` is drawn at `P + position + M (q − P)` with `M` the group's scale and turn. With a
 * new pivot `P'` the same picture needs `position' = position + (I − M)(P − P')`. `M` is the
 * group's at video time `at`, so only that frame is guaranteed to stay as it was: when the
 * group's scale or rotation have keyframes, other frames change. Every keyframe of the position,
 * and its static value, move by the same amount.
 *
 * Going to or from auto at a frame with no member on the picture is refused (the automatic
 * pivot there is only the frame's centre). A pivot already where it is asked to be changes
 * nothing and is no step of the undo history.
 */
export function setGroupPivot(draft: Draft, edit: PivotEdit): Outcome {
  const group = findGroup(draft, edit.group);
  if (group.kind !== 'video') refuse(`‘${group.name}’ is a sound group: it has no pivot`);
  if (group.locked) refuse(`‘${group.name}’ is locked`);
  if (edit.pivot !== null) {
    const problem = firstProblem(() => checkVec2(edit.pivot, 'pivot'));
    if (problem !== null) refuse(`Not a valid pivot: ${problem}`);
  }
  if (!Number.isFinite(edit.at)) refuse('The pivot needs a frame to keep as it is');
  const at = snap(draft, edit.at);
  const wasAuto = group.adjust.pivot === null;
  // The automatic pivot of a frame with nothing on the picture is the frame's centre: a number
  // with no meaning, which would shift the frames that do have members.
  if ((wasAuto || edit.pivot === null) && !hasMembers(draft, group, at)) {
    refuse(`No member of ‘${group.name}’ is on the picture at the playhead`);
  }
  const before = pivotAt(draft, group, at);
  const unchanged = wasAuto
    ? edit.pivot === null
    : edit.pivot !== null &&
      edit.pivot[0] === group.adjust.pivot![0] &&
      edit.pivot[1] === group.adjust.pivot![1];
  if (unchanged) return { label: `Pivot of ‘${group.name}’`, history: false };
  group.adjust.pivot = edit.pivot === null ? null : [edit.pivot[0], edit.pivot[1]];
  const after = pivotAt(draft, group, at);
  const { adjust } = group;
  const scale = numberAt(adjust.scale, at);
  const rotation = numberAt(adjust.rotation, at);
  if (!isIdentityTurn(scale, rotation)) {
    const [dx, dy] = lessTurned(turnOf(scale, rotation), [
      before[0] - after[0],
      before[1] - after[1],
    ]);
    adjust.position.value = [adjust.position.value[0] + dx, adjust.position.value[1] + dy];
    for (const key of adjust.position.keys) key.value = [key.value[0] + dx, key.value[1] + dy];
  }
  const label =
    edit.pivot === null ? 'Auto pivot for' : wasAuto ? 'Fix the pivot of' : 'Move the pivot of';
  return { label: `${label} ‘${group.name}’`, select: [group.id] };
}
