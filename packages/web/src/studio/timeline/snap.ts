/**
 * Snapping on the timeline: the times a dragged edge or clip is pulled to (the playhead, the
 * markers, the edges of every clip, the In and Out marks), and the pull.
 */

import { clipEnd, trackTransitions } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';

export interface SnapTarget {
  at: number;
  /** What the guide says it is. */
  what: 'playhead' | 'edge' | 'marker' | 'in' | 'out' | 'key';
}

/** How near (CSS pixels) an edge comes to a target to land on it. */
export const SNAP_PX = 7;

export interface SnapSources {
  timeline: Readonly<EditTimeline>;
  /** The project's frame length, ms (a transition's window is worked out on it). */
  frameMs: number;
  playhead: number;
  /** Misses, breaks' edges and the like, video ms. */
  markers: readonly number[];
  inOut: { in: number | null; out: number | null };
  /** Clips that move, and transitions being dragged (their own edges are no targets). */
  exclude: ReadonlySet<string>;
  /**
   * Keyframes being dragged (`owner:property:key`): no targets. The keyframes of the clips that
   * move are no targets either, as they move with them.
   */
  skipKeys?: ReadonlySet<string>;
}

/** The id `SnapSources.skipKeys` names a keyframe by. */
export const keyId = (owner: string, property: string, key: string): string =>
  `${owner}:${property}:${key}`;

/** The snap targets of `sources`. */
export function snapTargets(sources: SnapSources): SnapTarget[] {
  const { timeline, exclude } = sources;
  const targets: SnapTarget[] = [
    { at: 0, what: 'edge' },
    { at: sources.playhead, what: 'playhead' },
  ];
  for (const at of sources.markers) targets.push({ at, what: 'marker' });
  if (sources.inOut.in !== null) targets.push({ at: sources.inOut.in, what: 'in' });
  if (sources.inOut.out !== null) targets.push({ at: sources.inOut.out, what: 'out' });
  const skip = sources.skipKeys ?? new Set<string>();
  const addKeys = (owner: string, base: number, animated: object): void => {
    for (const [property, value] of Object.entries(animated)) {
      const keys = (value as { keys?: { id: string; at: number }[] } | null)?.keys;
      if (!Array.isArray(keys)) continue;
      for (const key of keys) {
        if (!skip.has(keyId(owner, property, key.id)))
          targets.push({ at: base + key.at, what: 'key' });
      }
    }
  };
  for (const group of timeline.groups) addKeys(group.id, 0, group.adjust);
  for (const track of [...timeline.video, ...timeline.audio]) {
    for (const clip of track.clips) {
      if (exclude.has(clip.id)) continue;
      if ('transform' in clip) addKeys(clip.id, clip.start, clip.transform);
      targets.push(
        { at: clip.start, what: 'edge' },
        { at: clipEnd(clip, timeline.clockRate), what: 'edge' },
      );
    }
  }
  // The ends of the transitions' windows, except those of a transition being dragged or of one
  // whose clips move (it moves with them).
  for (const track of timeline.video) {
    for (const window of trackTransitions(
      track,
      timeline.clockRate,
      sources.frameMs,
      timeline.playExtent,
    )) {
      const moving = [window.left, window.right].some(
        (clip) => clip !== null && exclude.has(clip.id),
      );
      if (moving || exclude.has(window.transition.id)) continue;
      targets.push({ at: window.start, what: 'edge' }, { at: window.end, what: 'edge' });
    }
  }
  return targets;
}

/** `time` pulled to the nearest target within `thresholdMs`; null when none is near. */
export function nearestTarget(
  time: number,
  targets: readonly SnapTarget[],
  thresholdMs: number,
): SnapTarget | null {
  let best: SnapTarget | null = null;
  let distance = thresholdMs;
  for (const target of targets) {
    const d = Math.abs(target.at - time);
    if (d <= distance && (best === null || d < distance)) {
      best = target;
      distance = d;
    }
  }
  return best;
}

/**
 * The shift that brings the edges of a span (`start`, `end`) to a target: the nearest of the two
 * edges' pulls; null when neither edge is near a target.
 */
export function snapSpanShift(
  start: number,
  end: number,
  targets: readonly SnapTarget[],
  thresholdMs: number,
): { shift: number; target: SnapTarget } | null {
  const a = nearestTarget(start, targets, thresholdMs);
  const b = nearestTarget(end, targets, thresholdMs);
  if (a === null && b === null) return null;
  if (b === null || (a !== null && Math.abs(a.at - start) <= Math.abs(b.at - end))) {
    return { shift: a!.at - start, target: a! };
  }
  return { shift: b.at - end, target: b };
}
