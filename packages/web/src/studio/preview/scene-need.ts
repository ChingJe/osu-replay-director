/**
 * Whether the clips of a time line need the play's scene data: a card (the intro cards, the
 * results). The preview asks for the data, and makes the views from it, before a frame shows one,
 * so that playing into a card does not stop to make them.
 */

import { clipsShowingPlayer } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { currentStyles } from '../../render/pack/installed-packs.ts';

export function needsSceneData(timeline: Readonly<EditTimeline>): boolean {
  return timeline.video.some((track) => track.clips.some((clip) => clip.kind === 'scene'));
}

/** Whether the preview asks for the scene data: the inspector's Player section reads it too. */
export function asksForSceneData(timeline: Readonly<EditTimeline>): boolean {
  return needsSceneData(timeline) || clipsShowingPlayer(timeline, currentStyles()).length > 0;
}
