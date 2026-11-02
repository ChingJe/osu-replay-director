/**
 * Replacing the file a clip plays with another of the same kind (a picture for a picture, a video
 * for a video, a sound for a sound): the clips keep their times, transforms, keyframes, groups
 * and links; only the file changes. The file of an element belongs to the layout (all the
 * element's clips change with it); the file of a sound clip belongs to the clip.
 */

import type { AssetRef, AssetType } from '@ord/core';
import { AUDIO_TYPES, VIDEO_TYPES } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';

/** The kind of file a file of `type` is replaced by: its own kind (an animation is a picture). */
export function replacementTypes(type: AssetType): readonly AssetType[] {
  if ((VIDEO_TYPES as readonly string[]).includes(type)) return VIDEO_TYPES;
  if ((AUDIO_TYPES as readonly string[]).includes(type)) return AUDIO_TYPES;
  return ['png', 'jpeg', 'webp', 'gif'];
}

/**
 * `timeline` with the sound clip `clipId` playing `asset` instead of its file; null when the clip
 * is no sound clip of a file (the sound of a video element follows the element's file).
 */
export function replaceSoundFile(
  timeline: Readonly<EditTimeline>,
  clipId: string,
  asset: AssetRef,
): EditTimeline | null {
  let found = false;
  const audio = timeline.audio.map((track) => ({
    ...track,
    clips: track.clips.map((clip) => {
      if (clip.id !== clipId || clip.kind !== 'media' || clip.source.kind !== 'asset') return clip;
      found = true;
      return { ...clip, source: { kind: 'asset' as const, asset: { ...asset } } };
    }),
  }));
  return found ? { ...timeline, audio } : null;
}
