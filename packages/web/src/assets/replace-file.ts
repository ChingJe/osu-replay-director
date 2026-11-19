/**
 * Replacing the file a clip plays with another of the same kind (a picture for a picture, a video
 * for a video, a sound for a sound): the clips keep their times, transforms, keyframes, groups
 * and links; only the file changes. The file of an element belongs to the layout (all the
 * element's clips change with it); the file of a sound clip belongs to the clip.
 */

import { SOUND_TYPES, VIDEO_TYPES } from '@ord/core';
import type { AssetRef, AssetType, VideoLayout } from '@ord/core';
import type { EditTimeline } from '@ord/core/edit';
import { currentStyles } from '../render/hud/pack/installed-packs.ts';

/** The kind of file a file of `type` is replaced by: its own kind (an animation is a picture). */
export function replacementTypes(type: AssetType): readonly AssetType[] {
  if ((VIDEO_TYPES as readonly string[]).includes(type)) return VIDEO_TYPES;
  if ((SOUND_TYPES as readonly string[]).includes(type)) return SOUND_TYPES;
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

/**
 * `layout` and `timeline` with every use of the file `from` (an element's file option, a sound
 * clip's file) replaced by `asset`.
 */
export function replaceEverywhere(
  layout: Readonly<VideoLayout>,
  timeline: Readonly<EditTimeline>,
  from: string,
  asset: AssetRef,
): { layout: VideoLayout; timeline: EditTimeline } {
  const elements = layout.elements.map((element) => {
    const options = Object.fromEntries(
      Object.entries(element.options).map(([key, value]) => [
        key,
        value === from ? asset.sha256 : value,
      ]),
    );
    return Object.entries(element.options).some(([, value]) => value === from)
      ? { ...element, options }
      : element;
  });
  let next: EditTimeline = { ...timeline };
  for (const track of timeline.audio) {
    for (const clip of track.clips) {
      if (
        clip.kind === 'media' &&
        clip.source.kind === 'asset' &&
        clip.source.asset.sha256 === from
      ) {
        next = replaceSoundFile(next, clip.id, asset) ?? next;
      }
    }
  }
  return { layout: { elements }, timeline: next };
}

/** The kinds of file that can replace the file `sha256`, by what uses it; null when nothing does. */
export function replacementTypesFor(
  layout: Readonly<VideoLayout>,
  timeline: Readonly<EditTimeline>,
  sha256: string,
): readonly AssetType[] | null {
  for (const element of layout.elements) {
    if (!Object.values(element.options).includes(sha256)) continue;
    const spec = currentStyles()
      .get(element.styleId)
      ?.options.find((option) => option.kind === 'asset');
    if (spec?.kind === 'asset') return spec.types;
  }
  for (const track of timeline.audio) {
    for (const clip of track.clips) {
      if (
        clip.kind === 'media' &&
        clip.source.kind === 'asset' &&
        clip.source.asset.sha256 === sha256
      ) {
        return replacementTypes(clip.source.asset.type);
      }
    }
  }
  return null;
}
