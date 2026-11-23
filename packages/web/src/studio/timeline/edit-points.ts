/**
 * The times the playhead jumps between with the up and down arrows, and the clips Ctrl+A
 * selects: both look at the tracks the user can edit, the way the razor's "every unlocked
 * track" does.
 */

import { clipEnd } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';

/** How near (ms) a point must be to the playhead to count as the playhead's own place. */
const SAME_PLACE_MS = 0.01;

/**
 * The tracks whose clips count: not locked, and for a video track not switched off (the eye is off,
 * so its clips are out of sight and out of the export). A muted track still counts: its clips are there.
 */
function reachableTracks(timeline: Readonly<EditTimeline>) {
  return [...timeline.video, ...timeline.audio].filter(
    (track) => !track.locked && !(track.kind === 'video' && track.disabled),
  );
}

/** The start and the end of every clip on the unlocked, switched-on tracks: ascending, no repeats. */
export function editPoints(timeline: Readonly<EditTimeline>): number[] {
  const points = new Set<number>();
  for (const track of reachableTracks(timeline)) {
    for (const clip of track.clips) {
      points.add(clip.start);
      points.add(clipEnd(clip, timeline.clockRate));
    }
  }
  return [...points].sort((a, b) => a - b);
}

/**
 * The edit point just after (`next`) or just before (`previous`) the time `from`, or null
 * when there is none in that direction.
 */
export function neighbourEditPoint(
  timeline: Readonly<EditTimeline>,
  from: number,
  direction: 'previous' | 'next',
): number | null {
  const points = editPoints(timeline);
  if (direction === 'next') return points.find((at) => at > from + SAME_PLACE_MS) ?? null;
  return points.findLast((at) => at < from - SAME_PLACE_MS) ?? null;
}

/** The ids of every clip on the unlocked tracks (an off track's too: it is out of the preview and the export, but still there to select). */
export function selectableClips(timeline: Readonly<EditTimeline>): string[] {
  return [...timeline.video, ...timeline.audio]
    .filter((track) => !track.locked)
    .flatMap((track) => track.clips.map((clip) => clip.id));
}
