/** A card: the preview makes its views before a frame shows one. */

import type { EditTimeline } from '@ord/core/edit';

export function needsSceneData(timeline: Readonly<EditTimeline>): boolean {
  return timeline.video.some((track) => track.clips.some((clip) => clip.kind === 'scene'));
}
