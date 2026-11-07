/**
 * The members of a video group as the pivot reads them, and a sampler of the pivot over time.
 *
 * `groupPivot` answers one instant and looks the group's tracks up again each time; baking and
 * dragging need the pivot at thousands of frames, so the sampler works the time windows of the
 * members out once. It computes the same numbers as `groupPivot`, in the same order, so the two
 * agree to the last bit (a test compares them).
 */

import type { LayoutRect } from '../../layout/resolution.ts';
import { REFERENCE_FRAME } from '../../layout/resolution.ts';
import { clipEnd } from '../clips.ts';
import type { Vec2, VideoClip, VideoTrack } from '../edit-timeline.ts';
import { staticBox } from '../groups.ts';
import { numberAt, vec2At } from '../keyframes.ts';
import { trackJoins } from '../transition.ts';

/** A clip and the video time it is on the picture for: its own span plus its transition windows. */
export interface MemberWindow {
  clip: VideoClip;
  /** Video ms; the clip is a member for `from <= t < to`. */
  from: number;
  to: number;
}

/**
 * The windows of the clips of `track`: a clip's span, widened by half the window of the
 * transition into it on the left and of the one out of it on the right (a cut has no window; a
 * transition next to a disabled clip does not exist). In the track's order.
 */
export function allWindows(
  track: Readonly<VideoTrack>,
  clockRate: number,
  frameMs: number,
): MemberWindow[] {
  const joins = trackJoins(track, clockRate, frameMs);
  const after = new Map<string, number>();
  for (const join of joins.values()) after.set(join.left, join.end - join.cut);
  return track.clips.map((clip) => {
    const join = joins.get(clip.id);
    return {
      clip,
      from: join === undefined ? clip.start : Math.min(clip.start, join.start),
      to: clipEnd(clip, clockRate) + (after.get(clip.id) ?? 0),
    };
  });
}

/** The box a clip's own transform gives it at `t`, axis-aligned (no rotation, no crop). */
export interface OwnBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A clip's own box at video time `t`, worked out as `groupPivot` does. */
export function ownBoxAt(
  clip: Readonly<VideoClip>,
  t: number,
  rects: ReadonlyMap<string, LayoutRect>,
): OwnBox {
  const box = staticBox(clip, rects);
  const rel = t - clip.start;
  const [dx, dy] = vec2At(clip.transform.position, rel);
  const scale = numberAt(clip.transform.scale, rel);
  const cx = box.x + box.width / 2 + dx;
  const cy = box.y + box.height / 2 + dy;
  const halfWidth = (box.width * scale) / 2;
  const halfHeight = (box.height * scale) / 2;
  return {
    left: cx - halfWidth,
    top: cy - halfHeight,
    right: cx + halfWidth,
    bottom: cy + halfHeight,
  };
}

/** The centre of the frame: the pivot of a group with nothing on the picture. */
export function frameCentre(): Vec2 {
  return [REFERENCE_FRAME.width / 2, REFERENCE_FRAME.height / 2];
}

/** The pivot of a union of boxes (or the frame's centre for none). */
export function pivotOf(boxes: readonly OwnBox[]): Vec2 {
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const box of boxes) {
    left = Math.min(left, box.left);
    right = Math.max(right, box.right);
    top = Math.min(top, box.top);
    bottom = Math.max(bottom, box.bottom);
  }
  if (left === Number.POSITIVE_INFINITY) return frameCentre();
  return [(left + right) / 2, (top + bottom) / 2];
}

/**
 * The pivot of a set of tracks over time: the members at an instant, and the centre of the union
 * of their own boxes. A fixed pivot is returned as it is. Track and clip flags other than
 * `disabled` do not matter (as for `groupPivot`); the group's own `disabled` is left out on
 * purpose, so that what a group would show if it were enabled can be baked.
 */
export class PivotSampler {
  readonly windows: MemberWindow[];
  /** Video ms where the set of members can change: every window's start and end, sorted, distinct. */
  readonly edges: number[];

  private readonly fixed: Readonly<Vec2> | null;
  private readonly rects: ReadonlyMap<string, LayoutRect>;

  constructor(
    tracks: readonly Readonly<VideoTrack>[],
    fixed: Readonly<Vec2> | null,
    clockRate: number,
    frameMs: number,
    rects: ReadonlyMap<string, LayoutRect>,
  ) {
    this.fixed = fixed;
    this.rects = rects;
    this.windows = [];
    for (const track of tracks) {
      if (track.disabled) continue;
      this.windows.push(
        ...allWindows(track, clockRate, frameMs).filter((window) => !window.clip.disabled),
      );
    }
    const edges = new Set<number>();
    for (const window of this.windows) {
      edges.add(window.from);
      edges.add(window.to);
    }
    this.edges = [...edges].sort((a, b) => a - b);
  }

  /** The members at `t`, in the order of the tracks. */
  membersAt(t: number): VideoClip[] {
    const members: VideoClip[] = [];
    for (const window of this.windows) {
      if (t >= window.from && t < window.to) members.push(window.clip);
    }
    return members;
  }

  /** The pivot at `t`; throws a `RangeError` when a member's box is not resolved. */
  at(t: number): Vec2 {
    if (this.fixed !== null) return [this.fixed[0], this.fixed[1]];
    const boxes: OwnBox[] = [];
    for (const member of this.membersAt(t)) boxes.push(ownBoxAt(member, t, this.rects));
    return pivotOf(boxes);
  }
}

/** Frame times closer than this to a bound (ms) count as on it: `k × frameMs` is not exact. */
const FRAME_SLACK = 1e-9;

/** The times `k × frameMs` with `from <= t < to` (a frame on a bound within rounding counts as on it), in order. */
export function frameTimes(from: number, to: number, frameMs: number): number[] {
  const times: number[] = [];
  for (let k = Math.ceil(from / frameMs - FRAME_SLACK); k * frameMs < to - FRAME_SLACK; k++) {
    // `+ 0` turns a −0 (from a frame just under 0) into 0.
    times.push(k * frameMs + 0);
  }
  return times;
}
