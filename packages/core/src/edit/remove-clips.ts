/** Taking clips off a time line together with what they leave empty. */

import { withoutClips } from './links.ts';
import type { AudioClip, EditTimeline, VideoClip } from './edit-timeline.ts';
import { settleTimelineTransitions } from './settle-transitions.ts';

/**
 * Removes the clips `gone` (and the links and transitions that name them) from `timeline`, in
 * place; the tracks they leave empty go too, and so do the groups left without tracks.
 */
export function removeClipsAndEmptyTracks(timeline: EditTimeline, gone: ReadonlySet<string>): void {
  if (gone.size === 0) return;
  timeline.links = withoutClips(timeline.links, gone);
  const emptied = new Set<string>();
  for (const track of [...timeline.video, ...timeline.audio]) {
    const kept = (track.clips as (VideoClip | AudioClip)[]).filter((clip) => !gone.has(clip.id));
    if (kept.length === track.clips.length) continue;
    (track as { clips: (VideoClip | AudioClip)[] }).clips = kept;
    if (kept.length === 0) emptied.add(track.id);
  }
  timeline.video = timeline.video.filter((track) => !emptied.has(track.id));
  timeline.audio = timeline.audio.filter((track) => !emptied.has(track.id));
  const used = new Set(
    [...timeline.video, ...timeline.audio].flatMap((track) =>
      track.group === null ? [] : [track.group],
    ),
  );
  timeline.groups = timeline.groups.filter((group) => used.has(group.id));
  settleTimelineTransitions(timeline);
}
