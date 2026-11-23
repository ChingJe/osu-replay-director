/**
 * Replacing the file a clip plays with another of the same kind (a picture for a picture, a video
 * for a video, a sound for a sound): the clips keep their times, transforms, keyframes, groups
 * and links; only the file changes. Replacing the file of an element clip changes that clip and
 * the sound clips linked to it that play the same file; the file of a sound clip belongs to the
 * clip. The library's Relink and the warning before an export replace a file everywhere
 * (`replaceEverywhere`).
 */

import { SOUND_TYPES, VIDEO_TYPES } from '@ord/core';
import type { AssetRef, AssetType } from '@ord/core';
import { elementClipFile, linkOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip } from '@ord/core/edit';
import { currentStyles } from '../render/pack/installed-packs.ts';

/** The kind of file a file of `type` is replaced by: its own kind (an animation is a picture). */
export function replacementTypes(type: AssetType): readonly AssetType[] {
  if ((VIDEO_TYPES as readonly string[]).includes(type)) return VIDEO_TYPES;
  if ((SOUND_TYPES as readonly string[]).includes(type)) return SOUND_TYPES;
  return ['png', 'jpeg', 'webp', 'gif'];
}

/** The key of the option of `clip`'s style that chooses its file; undefined for a clip without one. */
function fileOptionKey(clip: Readonly<ElementClip>): string | undefined {
  return currentStyles()
    .get(clip.styleId)
    ?.options.find((option) => option.kind === 'asset')?.key;
}

/** The kinds of file that can replace the file of element clip `clip`; null for a clip without one. */
export function clipFileTypes(clip: Readonly<ElementClip>): readonly AssetType[] | null {
  const spec = currentStyles()
    .get(clip.styleId)
    ?.options.find((option) => option.kind === 'asset');
  return spec?.kind === 'asset' ? spec.types : null;
}

/**
 * `timeline` with the sound clip `clipId` playing `asset` instead of its file; null when the clip
 * is no sound clip.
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
      if (clip.id !== clipId || clip.kind !== 'media') return clip;
      found = true;
      return { ...clip, source: { kind: 'asset' as const, asset: { ...asset } } };
    }),
  }));
  return found ? { ...timeline, audio } : null;
}

/**
 * `timeline` with the file of element clip `clipId` replaced by `asset`, and that of the sound
 * clips linked to it that play the same file; null when the clip has no file.
 */
export function replaceClipFile(
  timeline: Readonly<EditTimeline>,
  clipId: string,
  asset: AssetRef,
): EditTimeline | null {
  let clip: ElementClip | undefined;
  for (const track of timeline.video) {
    const found = track.clips.find((entry) => entry.id === clipId);
    if (found?.kind === 'element') clip = found;
  }
  const key = clip === undefined ? undefined : fileOptionKey(clip);
  const from = clip === undefined ? null : elementClipFile(clip, currentStyles());
  if (clip === undefined || key === undefined || from === null) return null;
  const linked = new Set(linkOf(timeline, clipId)?.clips ?? []);
  let next: EditTimeline = {
    ...timeline,
    video: timeline.video.map((track) => ({
      ...track,
      clips: track.clips.map((entry) =>
        entry.id === clipId && entry.kind === 'element'
          ? { ...entry, options: { ...entry.options, [key]: asset.sha256 } }
          : entry,
      ),
    })),
  };
  for (const track of timeline.audio) {
    for (const sound of track.clips) {
      if (sound.kind === 'media' && linked.has(sound.id) && sound.source.asset.sha256 === from) {
        next = replaceSoundFile(next, sound.id, asset) ?? next;
      }
    }
  }
  return next;
}

/** `timeline` with every use of the file `from` (an element clip's file, a sound clip's file) replaced by `asset`. */
export function replaceEverywhere(
  timeline: Readonly<EditTimeline>,
  from: string,
  asset: AssetRef,
): EditTimeline {
  let next: EditTimeline = {
    ...timeline,
    video: timeline.video.map((track) => ({
      ...track,
      clips: track.clips.map((clip) => {
        if (clip.kind !== 'element') return clip;
        const named = Object.values(clip.options).includes(from);
        if (!named) return clip;
        const options = Object.fromEntries(
          Object.entries(clip.options).map(([key, value]) => [
            key,
            value === from ? asset.sha256 : value,
          ]),
        );
        return { ...clip, options };
      }),
    })),
  };
  for (const track of timeline.audio) {
    for (const clip of track.clips) {
      if (clip.kind === 'media' && clip.source.asset.sha256 === from) {
        next = replaceSoundFile(next, clip.id, asset) ?? next;
      }
    }
  }
  return next;
}

/** The kinds of file that can replace the file `sha256`, by what uses it; null when nothing does. */
export function replacementTypesFor(
  timeline: Readonly<EditTimeline>,
  sha256: string,
): readonly AssetType[] | null {
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind !== 'element' || !Object.values(clip.options).includes(sha256)) continue;
      const types = clipFileTypes(clip);
      if (types !== null) return types;
    }
  }
  for (const track of timeline.audio) {
    for (const clip of track.clips) {
      if (clip.kind === 'media' && clip.source.asset.sha256 === sha256) {
        return replacementTypes(clip.source.asset.type);
      }
    }
  }
  return null;
}
