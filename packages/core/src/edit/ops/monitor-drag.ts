/**
 * Dragging clips on the monitor: the picture moves (or scales) by what the pointer did, and each
 * clip changes its own position and scale to show it, whatever its group does with it.
 *
 * A clip outside a group, or in one that leaves its members where they are at that time, moves
 * by the pointer's move. In a group that moves, scales or turns its members, the clip's own
 * value is worked out through the inverse of the group's similarity, with the pivot (the centre
 * of the members) it will have after the drag (`drag-solve.ts`), so that the clip is drawn
 * exactly where the pointer put it.
 */

import type { LayoutRect } from '../../layout/resolution.ts';
import { TIME_EPSILON } from '../clips.ts';
import type { Vec2, VideoClip, VideoGroup, VideoTrack } from '../edit-timeline.ts';
import { staticBox } from '../groups.ts';
import { numberAt, vec2At } from '../keyframes.ts';
import { TRANSFORM_LIMITS } from '../limits.ts';
import { solveGroupDrag } from './drag-solve.ts';
import type { DraggedMember } from './drag-solve.ts';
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
import { ownBoxAt, PivotSampler } from './group-members.ts';
import { writeValue } from './keys.ts';
import type { Outcome } from './outcome.ts';
import { applyTurn, turnOf } from './similarity.ts';
import type { TimelineEdit } from './timeline-edit.ts';

type Drag = Extract<TimelineEdit, { op: 'monitorDrag' }>['drag'];

/** The note added to the label when a group's pivot could not be solved for. */
const APPROXIMATE = "approximate: the group's pivot moves with its members";

/** A clip being dragged, with where it is and what the drag does to its scale. */
interface Dragged {
  clip: VideoClip;
  track: VideoTrack;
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

/** A clip's box before its own transform; refuses when the picture has no place for it. */
function boxOf(draft: Draft, clip: Readonly<VideoClip>): LayoutRect {
  try {
    return staticBox(clip, draft.ctx.resolvedRects);
  } catch {
    refuse(`${quoted(draft, clip)} has no place on the picture to drag from`);
  }
}

/**
 * The point a clip's own scale and turn hold still, as the compositor draws it: the centre of its
 * box, except for a failure effect without a rectangle, which it draws about the playfield's
 * centre (the pivot still counts the effect's box as the whole frame).
 */
function aboutOf(draft: Draft, clip: Readonly<VideoClip>): Vec2 {
  const box = boxOf(draft, clip);
  const playfield = draft.ctx.resolvedRects.get('playfield');
  const rect = clip.kind === 'fail' && clip.transform.rect === null ? playfield : undefined;
  const at = rect ?? box;
  return [at.x + at.width / 2, at.y + at.height / 2];
}

/** The group a clip is in when that group changes where its members are drawn at `at`. */
function turningGroup(draft: Draft, track: Readonly<VideoTrack>, at: number): VideoGroup | null {
  if (track.group === null) return null;
  const group = findGroup(draft, track.group);
  if (group.kind !== 'video') return null;
  const { position, scale, rotation } = group.adjust;
  const [x, y] = vec2At(position, at);
  return x === 0 && y === 0 && numberAt(scale, at) === 1 && numberAt(rotation, at) === 0
    ? null
    : group;
}

/** Drags clips that are not under a moving group, by the pointer's move or scale. */
function dragPlain(draft: Draft, { clip, rel }: Dragged, drag: Drag): void {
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

/**
 * Drags the clips of one group that moves its members. Returns false when the pivot could only
 * be kept where it was.
 */
function dragInGroup(
  draft: Draft,
  group: VideoGroup,
  dragged: readonly Dragged[],
  at: number,
  drag: Drag,
): boolean {
  const { adjust } = group;
  const tracks = draft.tl.video.filter((track) => track.group === group.id);
  const sampler = new PivotSampler(
    tracks,
    adjust.pivot,
    draft.tl.clockRate,
    draft.ctx.frameMs,
    draft.ctx.resolvedRects,
  );
  const shift = vec2At(adjust.position, at);
  const turn = turnOf(numberAt(adjust.scale, at), numberAt(adjust.rotation, at));
  const start = sampler.at(at);
  const present = new Set(sampler.membersAt(at).map((clip) => clip.id));
  const names = new Set(dragged.map(({ clip }) => clip.id));
  const others = sampler
    .membersAt(at)
    .filter((clip) => !names.has(clip.id))
    .map((clip) => ownBoxAt(clip, at, draft.ctx.resolvedRects));
  const members: DraggedMember[] = [];
  const centresOf: Vec2[] = [];
  for (const { clip, rel } of dragged) {
    const box = boxOf(draft, clip);
    const about = aboutOf(draft, clip);
    const here = vec2At(clip.transform.position, rel);
    const now: Vec2 = [about[0] + here[0], about[1] + here[1]];
    centresOf.push(about);
    const turned = applyTurn(turn, [now[0] - start[0], now[1] - start[1]]);
    const drawn: Vec2 = [start[0] + shift[0] + turned[0], start[1] + shift[1] + turned[1]];
    const target: Vec2 =
      drag.kind === 'move'
        ? [drawn[0] + drag.delta[0], drawn[1] + drag.delta[1]]
        : [
            drag.anchor[0] + drag.factor * (drawn[0] - drag.anchor[0]),
            drag.anchor[1] + drag.factor * (drawn[1] - drag.anchor[1]),
          ];
    const size = scaledTo(clip, rel, drag);
    members.push({
      target,
      half: [(box.width * size) / 2, (box.height * size) / 2],
      inUnion: present.has(clip.id),
      unionShift: [box.x + box.width / 2 - about[0], box.y + box.height / 2 - about[1]],
    });
  }
  const solution = solveGroupDrag({
    members,
    others,
    fixed: adjust.pivot,
    start,
    shift,
    turn,
  });
  dragged.forEach(({ clip, rel }, index) => {
    const [x, y] = solution.centres[index]!;
    const base = centresOf[index]!;
    const moved: Vec2 = [x - base[0], y - base[1]];
    const { position: limit } = TRANSFORM_LIMITS;
    if (
      !(Math.abs(moved[0]) <= limit.x && Math.abs(moved[1]) <= limit.y) ||
      !Number.isFinite(moved[0] + moved[1])
    ) {
      refuse(`That would move ${quoted(draft, clip)} out of range`);
    }
    writeValue(clip.transform.position, rel, moved);
    if (drag.kind === 'scale') writeValue(clip.transform.scale, rel, scaledTo(clip, rel, drag));
  });
  return solution.exact;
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
  const plain: Dragged[] = [];
  const grouped = new Map<string, { group: VideoGroup; dragged: Dragged[] }>();
  for (const id of free) {
    const { clip, track } = touch(draft, id, 'own');
    if (clip.kind === 'gameplayAudio' || !('transform' in clip) || track.kind !== 'video')
      refuse(`${quoted(draft, clip)} is not on the picture`);
    if (at < clip.start - TIME_EPSILON || at > endOf(draft, clip) + TIME_EPSILON) {
      refuse(`Move the playhead onto ${quoted(draft, clip)} to drag it`);
    }
    const entry: Dragged = { clip, track, rel: at - clip.start };
    const group = turningGroup(draft, track, at);
    if (group === null) plain.push(entry);
    else {
      const list = grouped.get(group.id) ?? { group, dragged: [] };
      list.dragged.push(entry);
      grouped.set(group.id, list);
    }
  }
  for (const entry of plain) dragPlain(draft, entry, edit.drag);
  let exact = true;
  for (const { group, dragged } of grouped.values()) {
    try {
      exact = dragInGroup(draft, group, dragged, at, edit.drag) && exact;
    } catch (error) {
      if (error instanceof RangeError) refuse(`‘${group.name}’: ${error.message}`);
      throw error;
    }
  }
  const what =
    free.length === 1 ? quoted(draft, placeOf(draft, free[0]!).clip) : `${free.length} clips`;
  return {
    label: `${edit.drag.kind === 'move' ? 'Move' : 'Scale'} ${what} on the picture${exact ? '' : ` (${APPROXIMATE})`}`,
    select: free,
  };
}
