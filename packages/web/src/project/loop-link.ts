/**
 * Loop of a video that has a sound. A video clip's own Loop is an option of its look (the picture
 * repeats), a sound file's is a field of its clip; a video clip and the sound clip linked to it
 * are one thing to the user, so changing the sound's Loop changes the video's (and the other
 * sounds of the same file linked to it) in the same step of the history. The core edit that sets
 * the video's Loop does the other direction (`setLook`).
 */

import { currentStyles } from '../render/pack/installed-packs.ts';
import { elementClipFile, linkOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip, MediaAudioClip } from '@ord/core/edit';
import type { StudioState } from './studio-state.ts';

/** The video clip `sound` is linked to and plays the sound of (the same file); null for none. */
export function linkedVideoOf(
  timeline: Readonly<EditTimeline>,
  sound: Readonly<MediaAudioClip>,
): ElementClip | null {
  const link = linkOf(timeline, sound.id);
  if (link === undefined) return null;
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (
        clip.kind === 'element' &&
        clip.type === 'video' &&
        link.clips.includes(clip.id) &&
        elementClipFile(clip, currentStyles()) === sound.source.asset.sha256
      ) {
        return clip;
      }
    }
  }
  return null;
}

/**
 * Sets Loop of the sound clip of a video as one step: the video clip's look and its linked
 * sounds of the same file. Nothing changes when a clip of them is on a locked track (the status
 * line says so).
 */
export function commitSoundLoop(
  state: StudioState,
  video: Readonly<ElementClip>,
  loop: boolean,
): void {
  state.edit({ op: 'setLook', clips: [video.id], option: { key: 'loop', value: loop } });
}
