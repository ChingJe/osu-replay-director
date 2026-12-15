/**
 * The one test for a change that would reach a locked track. What is refused is each caller's
 * own: it names the tracks the change reaches, and says what the person is told.
 */

import type { EditTimeline, VideoTrack } from '@ord/core/edit';

/** `text` when a locked video track of `timeline` is one that `reached` says the change reaches; else null. */
export function refuseLockedTrack(
  timeline: Pick<EditTimeline, 'video'>,
  reached: (track: VideoTrack) => boolean,
  text: string,
): string | null {
  return timeline.video.some((track) => track.locked && reached(track)) ? text : null;
}
