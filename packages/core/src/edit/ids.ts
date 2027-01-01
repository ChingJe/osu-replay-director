/**
 * The ids of a time line: groups, tracks, clips and links share one namespace, so a new id is
 * made against all of them.
 */

import { TRACK_ID_LENGTH } from './edit-timeline.ts';
import type { EditTimeline } from './edit-timeline.ts';

/** Every id of the time line (groups, tracks, clips, transitions, links). */
export function takenIds(timeline: Readonly<EditTimeline>): Set<string> {
  const ids = new Set<string>();
  for (const group of timeline.groups) ids.add(group.id);
  for (const link of timeline.links) ids.add(link.id);
  for (const track of [...timeline.video, ...timeline.audio]) {
    ids.add(track.id);
    for (const clip of track.clips) ids.add(clip.id);
    if (track.kind === 'video') for (const transition of track.transitions) ids.add(transition.id);
  }
  return ids;
}

/**
 * `base`, or `base-2`, `base-3`… when taken; the id is taken from then on. An id longer than
 * `TRACK_ID` takes is not made: `base` is cut short, and again to make room for the suffix.
 */
export function uniqueId(taken: Set<string>, base: string): string {
  let id = base.slice(0, TRACK_ID_LENGTH);
  for (let n = 2; taken.has(id); n++) {
    const suffix = `-${n}`;
    id = `${base.slice(0, TRACK_ID_LENGTH - suffix.length)}${suffix}`;
  }
  taken.add(id);
  return id;
}
