/**
 * Whether the clips of a time line need the play's scene data: a card (the intro cards, the
 * results) or a failure effect. The preview asks for the data, and makes the views from it,
 * before a frame shows one, so that playing into a card does not stop to make them.
 */

import type { EditTimeline } from '@ord/core/edit';

export function needsSceneData(timeline: Readonly<EditTimeline>): boolean {
  return timeline.video.some((track) =>
    track.clips.some((clip) => clip.kind === 'scene' || clip.kind === 'fail'),
  );
}
