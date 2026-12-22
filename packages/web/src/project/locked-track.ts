/**
 * The tests for a change that would reach a locked track. What is refused is each caller's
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

/**
 * `text` when a clip on a locked video or audio track of `before` is another object in `after`,
 * which was made from it clip by clip; else null.
 */
export function refuseLockedClips(
  before: Pick<EditTimeline, 'video' | 'audio'>,
  after: Pick<EditTimeline, 'video' | 'audio'>,
  text: string,
): string | null {
  const kept = new Set<unknown>(
    [...after.video, ...after.audio].flatMap((track): readonly unknown[] => track.clips),
  );
  const reached = [...before.video, ...before.audio].some(
    (track) => track.locked && track.clips.some((clip) => !kept.has(clip)),
  );
  return reached ? text : null;
}
