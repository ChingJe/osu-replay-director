/**
 * Where a video track's transitions really play: each transition's window in video time, shortened
 * where its clips are too short to hold it, and how much of it has to show a frozen frame because a
 * clip has no source left past (or before) its end. The frame plan, the interface and the edits
 * that keep transitions on their clips all read these windows, never the stored lengths.
 */

import { clipDuration, clipEnd, TIME_EPSILON } from './clips.ts';
import type { TransitionAlign, VideoClip, VideoTrack, VideoTransition } from './edit-timeline.ts';
import { extentOf, playOf } from './plays.ts';
import type { PlayExtents } from './plays.ts';

/** One transition as it plays. */
export interface TransitionWindow {
  transition: VideoTransition;
  /** The clip before the cut (null for a transition on a clip's start). */
  left: VideoClip | null;
  /** The clip after the cut (null for a transition on a clip's end). */
  right: VideoClip | null;
  /** The cut (the clip's edge for a transition on one), video ms. */
  cut: number;
  /** The window actually played, video ms; `end - start` is at most `transition.durationMs`. */
  start: number;
  end: number;
  /** Shorter than asked: a clip was too short to hold the whole of it. */
  shortened: boolean;
  /**
   * How long each side shows a frozen frame: `left` after the left clip's end (it has no more
   * source), `right` before the right clip's start. Zero for a transition on one clip's edge.
   */
  held: { left: number; right: number };
  /** False when it does not play: shorter than two frames, or a clip it touches is disabled. */
  plays: boolean;
}

/** The share of a join's window before the cut (the rest is after it). */
function shareBefore(align: TransitionAlign): number {
  return align === 'end' ? 1 : align === 'center' ? 0.5 : 0;
}

/** Where a transition is on the time line (a clip's edge, or the cut), video ms; null when its clip is not on the track. */
export function transitionPosition(
  track: Readonly<VideoTrack>,
  transition: Readonly<VideoTransition>,
  clockRate: number,
): number | null {
  const { at } = transition;
  const clip = (id: string) => track.clips.find((candidate) => candidate.id === id);
  if (at.edge === 'start') return clip(at.clip)?.start ?? null;
  if (at.edge === 'end') {
    const found = clip(at.clip);
    return found === undefined ? null : clipEnd(found, clockRate);
  }
  return clip(at.right)?.start ?? null;
}

/** How long (video ms) the clip's own source goes on past its end, for a window reaching past it. */
function sourceAfter(clip: Readonly<VideoClip>, clockRate: number, extents: PlayExtents): number {
  const { end } = extentOf(extents, playOf(clip));
  switch (clip.kind) {
    case 'playfield':
      return Math.max(0, (end - clip.outPoint) / clockRate);
    case 'element':
      return clip.replay === null
        ? Number.POSITIVE_INFINITY
        : Math.max(0, (end - (clip.replay.inPoint + clip.duration * clockRate)) / clockRate);
    case 'scene':
    case 'fail':
      return 0;
    case 'background':
    case 'storyboard':
      return Number.POSITIVE_INFINITY;
  }
}

/** How long (video ms) the clip's own source goes back before its start. */
function sourceBefore(clip: Readonly<VideoClip>, clockRate: number, extents: PlayExtents): number {
  const { start } = extentOf(extents, playOf(clip));
  switch (clip.kind) {
    case 'playfield':
      return Math.max(0, (clip.inPoint - start) / clockRate);
    case 'element':
      return clip.replay === null
        ? Number.POSITIVE_INFINITY
        : Math.max(0, (clip.replay.inPoint - start) / clockRate);
    case 'scene':
      return clip.inPoint;
    case 'fail':
      return 0;
    case 'background':
    case 'storyboard':
      return Number.POSITIVE_INFINITY;
  }
}

/**
 * The windows of `track`'s transitions in their order. A clip cannot hold more of its transitions
 * than its own length: working from the first, a window is shortened (keeping its alignment)
 * until the parts of it lying on a clip fit what the clip has left after the transition at its
 * other end; one left under two frames does not play. A transition whose clips are not on the
 * track is left out.
 */
export function trackTransitions(
  track: Readonly<VideoTrack>,
  clockRate: number,
  frameMs: number,
  extents: PlayExtents,
): TransitionWindow[] {
  const byId = new Map(track.clips.map((clip) => [clip.id, clip]));
  const used = new Map<string, number>();
  const windows: TransitionWindow[] = [];
  for (const transition of track.transitions) {
    const { at } = transition;
    let left: VideoClip | null = null;
    let right: VideoClip | null = null;
    let before: number;
    if (at.edge === 'start') {
      right = byId.get(at.clip) ?? null;
      before = 0;
    } else if (at.edge === 'end') {
      left = byId.get(at.clip) ?? null;
      before = 1;
    } else {
      left = byId.get(at.left) ?? null;
      right = byId.get(at.right) ?? null;
      before = shareBefore(at.align);
    }
    if ((at.edge !== 'start' && left === null) || (at.edge !== 'end' && right === null)) continue;
    const cut = right === null ? clipEnd(left!, clockRate) : right.start;
    // What each clip has left for this transition: the parts of the window on it must fit.
    const share = (clip: VideoClip, fraction: number): number =>
      fraction > 0
        ? (clipDuration(clip, clockRate) - (used.get(clip.id) ?? 0)) / fraction
        : Infinity;
    let length = transition.durationMs;
    if (left !== null) length = Math.min(length, share(left, before));
    if (right !== null) length = Math.min(length, share(right, 1 - before));
    length = Math.max(0, length);
    const off = left?.disabled === true || right?.disabled === true;
    const plays = !off && length >= 2 * frameMs - TIME_EPSILON;
    if (plays) {
      if (left !== null && before > 0)
        used.set(left.id, (used.get(left.id) ?? 0) + before * length);
      if (right !== null && before < 1) {
        used.set(right.id, (used.get(right.id) ?? 0) + (1 - before) * length);
      }
    }
    const held = { left: 0, right: 0 };
    if (left !== null && right !== null) {
      held.left = Math.max(0, (1 - before) * length - sourceAfter(left, clockRate, extents));
      held.right = Math.max(0, before * length - sourceBefore(right, clockRate, extents));
    }
    windows.push({
      transition,
      left,
      right,
      cut,
      start: cut - before * length,
      end: cut + (1 - before) * length,
      shortened: length < transition.durationMs - TIME_EPSILON,
      held,
      plays,
    });
  }
  return windows;
}
