/**
 * Groups (folders of adjacent tracks of one kind) as the interface, the frame plan and the edit
 * operations read them: the units of a group row, the draw order the priorities give, and the
 * pivot a video group's adjustment turns and scales about.
 */

import type { LayoutRect } from '../layout/resolution.ts';
import { REFERENCE_FRAME } from '../layout/resolution.ts';
import { clipEnd, clipPlaces, TIME_EPSILON } from './clips.ts';
import type {
  AudioTrack,
  EditTimeline,
  Group,
  Vec2,
  VideoClip,
  VideoTrack,
} from './edit-timeline.ts';
import { numberAt, vec2At } from './keyframes.ts';
import { trackJoins } from './transition.ts';

/** The tracks of `group`, in their list's order. */
function groupTracks(
  timeline: Readonly<EditTimeline>,
  group: Readonly<Group>,
): readonly (VideoTrack | AudioTrack)[] {
  const tracks: readonly (VideoTrack | AudioTrack)[] =
    group.kind === 'video' ? timeline.video : timeline.audio;
  return tracks.filter((track) => track.group === group.id);
}

function findGroup(timeline: Readonly<EditTimeline>, groupId: string): Group {
  const group = timeline.groups.find((candidate) => candidate.id === groupId);
  if (group === undefined) throw new RangeError(`No group ${groupId}`);
  return group;
}

/** One block of a group row: video ms from `start` to `end`, and its clips. */
export interface Unit {
  start: number;
  end: number;
  clips: string[];
}

/**
 * The units of a group row: the clips of every member track joined by overlapping in time
 * (touching does not join them), disabled clips included. A unit spans its earliest start to its
 * latest end; the units of a group do not overlap. In time order, each unit's clips by start (then
 * by track, then by place on the track). Computed, never stored. Throws a `RangeError` for an
 * unknown group.
 *
 * @internal Not used by the application yet (only the edit time line and its tests call it).
 */
export function unitsOf(timeline: Readonly<EditTimeline>, groupId: string): Unit[] {
  const group = findGroup(timeline, groupId);
  const items: { id: string; start: number; end: number; track: number; order: number }[] = [];
  groupTracks(timeline, group).forEach((track, trackOrder) => {
    track.clips.forEach((clip, order) => {
      const end = clipEnd(clip, timeline.clockRate);
      items.push({ id: clip.id, start: clip.start, end, track: trackOrder, order });
    });
  });
  items.sort((a, b) => a.start - b.start || a.track - b.track || a.order - b.order);
  const units: Unit[] = [];
  for (const item of items) {
    const last = units[units.length - 1];
    if (last !== undefined && item.start < last.end - TIME_EPSILON) {
      last.clips.push(item.id);
      last.end = Math.max(last.end, item.end);
    } else {
      units.push({ start: item.start, end: item.end, clips: [item.id] });
    }
  }
  return units;
}

/**
 * The clips of `unit` whose `edge` is level with the unit's (within half a frame of `frameMs`):
 * what trimming that edge of the unit on the group row trims. In the unit's order.
 *
 * @internal Not used by the application yet (only the edit time line and its tests call it).
 */
export function unitEdgeMembers(
  timeline: Readonly<EditTimeline>,
  unit: { readonly clips: readonly string[] },
  edge: 'start' | 'end',
  frameMs: number,
): string[] {
  const places = clipPlaces(timeline);
  const edges: { id: string; at: number }[] = [];
  for (const id of unit.clips) {
    const place = places.get(id);
    if (place === undefined) continue;
    const at = edge === 'start' ? place.clip.start : clipEnd(place.clip, timeline.clockRate);
    edges.push({ id, at });
  }
  if (edges.length === 0) return [];
  const level =
    edge === 'start'
      ? Math.min(...edges.map((entry) => entry.at))
      : Math.max(...edges.map((entry) => entry.at));
  return edges.filter((entry) => Math.abs(entry.at - level) <= frameMs / 2).map((e) => e.id);
}

/**
 * The order the video tracks draw in: their indexes in `video`, back to front. Each track draws by
 * `p = track.priority ?? its group's priority ?? 0`, sorted by `(p, index)`: a higher priority
 * draws in front, an equal one by position (higher up in front). So with no priority set the draw
 * order is the position; a positive priority draws in front of every track without one and a
 * negative one behind them, whatever the positions; a group's priority moves its members together
 * (they are adjacent, so they stay together), and a member's own priority takes it out of the
 * group's place alone. Plain integer comparisons, independent of anything but the time line.
 *
 * @internal Not used by the application yet (only the edit time line and its tests call it).
 */
export function drawOrder(timeline: Readonly<EditTimeline>): number[] {
  const groupPriority = new Map<string, number | null>();
  for (const group of timeline.groups) {
    if (group.kind === 'video') groupPriority.set(group.id, group.priority);
  }
  const keys = timeline.video.map((track, index) => {
    const ofGroup = track.group === null ? null : (groupPriority.get(track.group) ?? null);
    return { index, priority: track.priority ?? ofGroup ?? 0 };
  });
  keys.sort((a, b) => a.priority - b.priority || a.index - b.index);
  return keys.map((key) => key.index);
}

/** The frame of the reference picture: the box of cards and failure effects. */
const FULL_FRAME: Readonly<LayoutRect> = Object.freeze({
  x: 0,
  y: 0,
  width: REFERENCE_FRAME.width,
  height: REFERENCE_FRAME.height,
});

/** The pivot of a group with no member on the picture: the frame's centre. */
const FRAME_CENTRE: Readonly<Vec2> = Object.freeze([
  REFERENCE_FRAME.width / 2,
  REFERENCE_FRAME.height / 2,
]) as Readonly<Vec2>;

/** A clip's box before its own transform: its `rect`, or the one drawn when that is null. */
export function staticBox(
  clip: Readonly<VideoClip>,
  resolvedRects: ReadonlyMap<string, LayoutRect>,
) {
  if (clip.transform.rect !== null) return clip.transform.rect;
  if (clip.kind === 'scene' || clip.kind === 'fail') return FULL_FRAME;
  const key = clip.kind === 'gameplay' ? 'playfield' : clip.elementId;
  const rect = resolvedRects.get(key);
  if (rect === undefined) throw new RangeError(`No resolved box for ${key}`);
  return rect;
}

/**
 * The pivot of the video group `groupId` at video time `t`, in reference pixels.
 *
 * A fixed pivot (`adjust.pivot`) is returned as it is. Otherwise (auto) it is the centre of the
 * union of the members' own boxes at `t`. The members are, track by track in `video`'s order, the
 * clips on the picture at `t`: track and group not disabled, clip not disabled, `t` within the
 * clip, or within a transition's window on either side of its cut (both clips count there, the
 * left one first). `hidden` does not matter (it hides only in the preview, and the preview and
 * the export must turn about the same point); a member at opacity 0 counts. A member's own box is
 * its box (`rect`, else `resolvedRects` by element id or `playfield`; cards and failure effects
 * fill the frame) moved by its own position and scaled about its centre by its own scale (at
 * `t − clip.start`), axis-aligned: its rotation and crop are left out, so that the pivot does not
 * drift while a member turns. No member: the frame's centre. Only additions, multiplications,
 * min, max and halving in a fixed order, so every computer gets the same point.
 *
 * `frameMs` is the project's frame length (a transition under two frames is a cut). Throws a
 * `RangeError` when the group is unknown or not a video group, or a member's box is not resolved.
 *
 * @internal Not used by the application yet (only the edit time line and its tests call it).
 */
export function groupPivot(
  timeline: Readonly<EditTimeline>,
  groupId: string,
  t: number,
  resolvedRects: ReadonlyMap<string, LayoutRect>,
  frameMs: number,
): Vec2 {
  const group = findGroup(timeline, groupId);
  if (group.kind !== 'video') throw new RangeError(`Group ${groupId} is not a video group`);
  if (group.adjust.pivot !== null) return [group.adjust.pivot[0], group.adjust.pivot[1]];
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  if (!group.disabled) {
    for (const track of timeline.video) {
      if (track.group !== group.id || track.disabled) continue;
      for (const clip of membersAt(track, t, timeline.clockRate, frameMs)) {
        const box = staticBox(clip, resolvedRects);
        const rel = t - clip.start;
        const [dx, dy] = vec2At(clip.transform.position, rel);
        const scale = numberAt(clip.transform.scale, rel);
        const cx = box.x + box.width / 2 + dx;
        const cy = box.y + box.height / 2 + dy;
        const halfWidth = (box.width * scale) / 2;
        const halfHeight = (box.height * scale) / 2;
        left = Math.min(left, cx - halfWidth);
        right = Math.max(right, cx + halfWidth);
        top = Math.min(top, cy - halfHeight);
        bottom = Math.max(bottom, cy + halfHeight);
      }
    }
  }
  if (left === Number.POSITIVE_INFINITY) return [FRAME_CENTRE[0], FRAME_CENTRE[1]];
  return [(left + right) / 2, (top + bottom) / 2];
}

/** The enabled clips of `track` on the picture at `t`, transition windows included, in track order. */
function membersAt(
  track: Readonly<VideoTrack>,
  t: number,
  clockRate: number,
  frameMs: number,
): VideoClip[] {
  const joins = trackJoins(track, clockRate, frameMs);
  const windowAfter = new Map<string, number>();
  for (const join of joins.values()) windowAfter.set(join.left, join.duration / 2);
  const members: VideoClip[] = [];
  for (const clip of track.clips) {
    if (clip.disabled) continue;
    const before = joins.get(clip.id)?.duration ?? 0;
    const from = clip.start - before / 2;
    const to = clipEnd(clip, clockRate) + (windowAfter.get(clip.id) ?? 0);
    if (t >= from && t < to) members.push(clip);
  }
  return members;
}
