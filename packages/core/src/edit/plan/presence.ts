/**
 * What one video track shows at one instant: nothing, one clip, or (inside a transition's
 * window) the two clips of its cut. Worked out from the track's joins, which are computed once per
 * track and frame by the caller (`trackJoins` goes over the whole track).
 */

import { clipEnd, TIME_EPSILON } from '../clips.ts';
import type { GameplayClip, VideoClip, VideoTrack } from '../edit-timeline.ts';
import type { trackJoins } from '../transition.ts';

/** A join as played (see `trackJoins`). */
export type Join = ReturnType<typeof trackJoins> extends Map<string, infer J> ? J : never;
export type Joins = ReadonlyMap<string, Join>;

/** The join into a clip and the clip before it. */
export interface Incoming {
  join: Join;
  left: GameplayClip;
}

export type Presence =
  | { kind: 'clip'; clip: VideoClip; incoming: Incoming | null }
  | {
      kind: 'window';
      join: Join;
      left: GameplayClip;
      right: GameplayClip;
      /** The join into the left clip, when it has one (its HUD may still be fading back in). */
      leftIncoming: Incoming | null;
    };

/** Where the clip at `index` ends: at the next clip's start when they touch (within rounding). */
function endOf(clips: readonly VideoClip[], index: number, clockRate: number): number {
  const end = clipEnd(clips[index]!, clockRate);
  const next = clips[index + 1];
  return next !== undefined && Math.abs(end - next.start) <= TIME_EPSILON ? next.start : end;
}

function incomingOf(clips: readonly VideoClip[], index: number, joins: Joins): Incoming | null {
  const join = joins.get(clips[index]!.id);
  const left = clips[index - 1];
  if (join === undefined || left === undefined) return null;
  return { join, left: left as GameplayClip };
}

/**
 * What `track` shows at video time `t`: the window of a join with a length when `t` is in
 * `[cut − length / 2, cut + length / 2)`; else the enabled clip with `start ≤ t < end`; else null
 * (empty time, which is black). A disabled clip is empty time; the joins already leave out the ones
 * next to it.
 */
export function presenceAt(
  track: Readonly<VideoTrack>,
  joins: Joins,
  clockRate: number,
  t: number,
): Presence | null {
  const clips = track.clips;
  let found: Presence | null = null;
  for (let index = 0; index < clips.length; index++) {
    const clip = clips[index]!;
    const join = joins.get(clip.id);
    const half = join === undefined ? 0 : join.duration / 2;
    // Sorted by start, and a window never reaches before the previous clip's start.
    if (clip.start - half > t) break;
    if (clip.disabled) continue;
    if (join !== undefined && half > 0 && t >= join.cut - half && t < join.cut + half) {
      return {
        kind: 'window',
        join,
        left: clips[index - 1] as GameplayClip,
        right: clip as GameplayClip,
        leftIncoming: index >= 2 ? incomingOf(clips, index - 1, joins) : null,
      };
    }
    if (t >= clip.start && t < endOf(clips, index, clockRate)) {
      found = { kind: 'clip', clip, incoming: incomingOf(clips, index, joins) };
    }
  }
  return found;
}
