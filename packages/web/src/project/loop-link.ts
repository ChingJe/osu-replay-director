/**
 * Loop of a video that has a sound. A video's own Loop is an option of its element (the picture
 * repeats), a sound file's is a field of its clip; a video clip and the sound clip linked to it
 * are one thing to the user, so changing one changes the other in the same step of the history.
 */

import type { VideoLayout } from '@ord/core';
import type { EditTimeline, MediaAudioClip } from '@ord/core/edit';
import { elementName, setOption } from './layout-edit.ts';
import type { StudioProject } from './project.ts';
import type { StudioState } from './studio-state.ts';

/**
 * The sound clips of the video element `elementId` that are linked to one of its pictures: each
 * is the sound of a picture of its own element, and no other sound is meant by the video's Loop.
 */
export function soundsOfVideo(
  timeline: Readonly<EditTimeline>,
  elementId: string,
): MediaAudioClip[] {
  const pictures = new Set(
    timeline.video.flatMap((track) =>
      track.clips.flatMap((clip) =>
        clip.kind === 'element' && clip.elementId === elementId ? [clip.id] : [],
      ),
    ),
  );
  const linked = new Set(
    timeline.links.flatMap((link) => (link.clips.some((id) => pictures.has(id)) ? link.clips : [])),
  );
  return timeline.audio.flatMap((track) =>
    track.clips.flatMap((clip) =>
      clip.kind === 'media' &&
      clip.source.kind === 'element' &&
      clip.source.elementId === elementId &&
      linked.has(clip.id)
        ? [clip]
        : [],
    ),
  );
}

/**
 * The layout and time line with Loop of video element `elementId` set to `loop`: the element's
 * option, and the loop of the sound clips in `sounds` (ids; every linked sound of the element when
 * absent).
 */
export function withVideoLoop(
  project: Pick<StudioProject, 'layout' | 'timeline'>,
  elementId: string,
  loop: boolean,
  sounds?: ReadonlySet<string>,
): { layout: VideoLayout; timeline: EditTimeline } {
  const timeline = structuredClone(project.timeline);
  const chosen = new Set(
    soundsOfVideo(timeline, elementId)
      .map((clip) => clip.id)
      .filter((id) => sounds === undefined || sounds.has(id)),
  );
  for (const track of timeline.audio) {
    for (const clip of track.clips) {
      if (clip.kind === 'media' && chosen.has(clip.id)) clip.loop = loop;
    }
  }
  return { layout: setOption(project.layout, elementId, 'loop', loop), timeline };
}

/** Sets Loop of a video element and of its linked sounds as one step; `sounds` limits the sounds. */
export function commitVideoLoop(
  state: StudioState,
  elementId: string,
  loop: boolean,
  sounds?: ReadonlySet<string>,
): void {
  const element = state.layout.elements.find((entry) => entry.id === elementId);
  if (element === undefined) return;
  const own = new Set(soundsOfVideo(state.timeline, elementId).map((clip) => clip.id));
  const blocked = state.timeline.audio.some(
    (track) =>
      track.locked &&
      track.clips.some((clip) => own.has(clip.id) && (sounds === undefined || sounds.has(clip.id))),
  );
  if (blocked) {
    state.say('A sound linked to this video is on a locked track: unlock it to change Loop.');
    return;
  }
  const next = withVideoLoop(state.project, elementId, loop, sounds);
  state.commit(next, `Loop of ${elementName(element)}`);
}
