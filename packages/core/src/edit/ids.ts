/**
 * The ids of a time line: groups, tracks, clips and links share one namespace, so a new id is
 * made against all of them.
 */

import type { EditTimeline } from './edit-timeline.ts';

/** Every id of the time line (groups, tracks, clips, links). */
export function takenIds(timeline: Readonly<EditTimeline>): Set<string> {
  const ids = new Set<string>();
  for (const group of timeline.groups) ids.add(group.id);
  for (const link of timeline.links) ids.add(link.id);
  for (const track of [...timeline.video, ...timeline.audio]) {
    ids.add(track.id);
    for (const clip of track.clips) ids.add(clip.id);
  }
  return ids;
}

/** `base`, or `base-2`, `base-3`… when taken; the id is taken from then on. */
export function uniqueId(taken: Set<string>, base: string): string {
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  taken.add(id);
  return id;
}
