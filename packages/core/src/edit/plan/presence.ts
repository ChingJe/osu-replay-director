/**
 * What one video track shows at one instant: nothing, one clip, or (inside a transition's
 * window) the two clips of its join. Worked out from the track's joins, which are computed once per
 * track and frame by the caller (`trackJoins` goes over the whole track).
 */

import { clipEnd, TIME_EPSILON } from '../clips.ts';
import type { GameplayClip, VideoClip, VideoTrack } from '../edit-timeline.ts';
import type { Join } from '../transition.ts';

/** The joins of a track by the id of the clip they lead into (see `trackJoins`). */
export type Joins = ReadonlyMap<string, Join>;

/** The join into a clip and the clip before it. */
export interface Incoming {
  join: Join;
  left: VideoClip;
}

/** A join between two gameplay clips, and a join with a card. */
export type PlayJoin = Join & { join: { kind: 'play' } };
export type CardJoin = Join & { join: { kind: 'card' } };

/**
 * What a track shows: a clip; inside the window of a join between plays, the two plays; inside
 * the window of a join with a card, the clips on its two sides (a play, a failure effect or a
 * card). The kind of window says which join it is, so that a play window is typed with two plays.
 */
export type Presence =
  | { kind: 'clip'; clip: VideoClip; incoming: Incoming | null }
  | {
      kind: 'window';
      join: PlayJoin;
      left: GameplayClip;
      right: GameplayClip;
      /** The join into the left clip, when it has one (its HUD may still be fading back in). */
      leftIncoming: Incoming | null;
    }
  | {
      kind: 'cardWindow';
      join: CardJoin;
      left: VideoClip;
      right: VideoClip;
      leftIncoming: Incoming | null;
    };

function isCardJoin(join: Join): join is CardJoin {
  return join.join.kind === 'card';
}

function isPlayJoin(join: Join): join is PlayJoin {
  return join.join.kind === 'play';
}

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
  return { join, left };
}

/**
 * What `track` shows at video time `t`: the window of a join with a length when `t` is in
 * `[join.start, join.end)`; else the enabled clip with `start ≤ t < end`; else null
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
    // Sorted by start, and a window never reaches before the previous clip's start.
    if ((join?.start ?? clip.start) > t) break;
    if (clip.disabled) continue;
    if (join !== undefined && join.duration > 0 && t >= join.start && t < join.end) {
      const left = clips[index - 1]!;
      const leftIncoming = index >= 2 ? incomingOf(clips, index - 1, joins) : null;
      if (isCardJoin(join)) return { kind: 'cardWindow', join, left, right: clip, leftIncoming };
      if (isPlayJoin(join) && left.kind === 'gameplay' && clip.kind === 'gameplay') {
        return { kind: 'window', join, left, right: clip, leftIncoming };
      }
      throw new RangeError('A join between plays must be between two gameplay clips');
    }
    if (t >= clip.start && t < endOf(clips, index, clockRate)) {
      found = { kind: 'clip', clip, incoming: incomingOf(clips, index, joins) };
    }
  }
  return found;
}
