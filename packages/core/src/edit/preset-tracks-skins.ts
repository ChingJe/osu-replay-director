/**
 * The skin of the mod icons in saved tracks. A layout preset names the skin (the library of
 * another computer has other ids); laying the tracks needs the skin's id in this library, which
 * `withSkinIds` gives each clip, once, before they are laid. A name the library has no skin of
 * leaves the clip with text badges and is told to the caller, each name once.
 */

import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { clipDrawsSkin } from '../styles/skin-reads.ts';
import type { PlayNumber } from './plays.ts';
import type { LayoutPresetElementClip, LayoutPresetTracks } from './preset-tracks.ts';
import type { FrameShape } from '../styles/reference-frame.ts';

/**
 * `tracks` with each saved element clip's `skinName` turned into the `skinId` of that skin, and the
 * names no skin has: `missing` for clips that draw mod icons (they draw text badges), and
 * `missingElements` for clips that draw the skin's images in `styles` (they take the fallback skin,
 * see `withSkinFallback`). A name is in a list once, in the second once for each play.
 */
export function withSkinIds(
  tracks: Readonly<LayoutPresetTracks>,
  skinIdOf: (name: string) => string | null,
  shape: FrameShape,
  styles: StyleRegistry = BUILTIN_STYLES,
): {
  tracks: LayoutPresetTracks;
  missing: string[];
  missingElements: { name: string; play: PlayNumber }[];
} {
  const missing: string[] = [];
  const missingElements: { name: string; play: PlayNumber }[] = [];
  const video = tracks.video.map((entry) => {
    if (!('clips' in entry)) return entry;
    const clips = entry.clips.map((clip): LayoutPresetElementClip => {
      const { skinName, ...rest } = clip;
      if (skinName === undefined) return rest;
      const skinId = skinIdOf(skinName);
      if (skinId !== null) return { ...rest, skinId };
      if (!clipDrawsSkin(styles, { ...clip, shape })) {
        if (!missing.includes(skinName)) missing.push(skinName);
      } else {
        const play = clip.play ?? 1;
        const known = missingElements.some((one) => one.name === skinName && one.play === play);
        if (!known) missingElements.push({ name: skinName, play });
      }
      return rest;
    });
    return { ...entry, clips };
  });
  return { tracks: { ...tracks, video }, missing, missingElements };
}

/** A clip that names no skin takes that of the video it is laid on (see `withSkinFallback`). */
export function withoutSkin(
  tracks: Readonly<LayoutPresetTracks>,
  name: string,
  shape: FrameShape,
  styles: StyleRegistry = BUILTIN_STYLES,
): LayoutPresetTracks {
  const wanted = name.toLowerCase();
  const video = tracks.video.map((entry) => {
    if (!('clips' in entry)) return entry;
    const clips = entry.clips.map((clip): LayoutPresetElementClip => {
      if (clip.skinName?.toLowerCase() !== wanted || !clipDrawsSkin(styles, { ...clip, shape })) {
        return clip;
      }
      const { skinName: _name, ignoreBeatmapSkin: _ignore, ...rest } = clip;
      return rest;
    });
    return { ...entry, clips };
  });
  return { ...tracks, video };
}

/** The skin the saved element clips that draw a skin take when the layout preset names none: the one the skin part of the same layout preset gives the playfield clips, or the project's own. */
export interface SkinFallback {
  /** The library's id of the skin (when the clips are about to be laid). */
  skinId?: string;
  /** The skin's name (when the tracks are compared with the project's). */
  skinName?: string;
  /** Whether the beatmap's skin elements are left out. */
  ignoreBeatmapSkin: boolean;
}

/**
 * `tracks` with a skin for the saved clips that draw a skin's images and name none: that of the
 * playfield clips, `first` or, in a video of two plays, `second`. A clip without `ignoreBeatmapSkin`
 * was saved before skin elements had a skin of their own and takes it whatever skin it names.
 */
export function withSkinFallback(
  tracks: Readonly<LayoutPresetTracks>,
  first: Readonly<SkinFallback>,
  shape: FrameShape,
  styles: StyleRegistry = BUILTIN_STYLES,
  second: Readonly<SkinFallback> = first,
): LayoutPresetTracks {
  const video = tracks.video.map((entry) => {
    if (!('clips' in entry)) return entry;
    const clips = entry.clips.map((clip): LayoutPresetElementClip => {
      if (!clipDrawsSkin(styles, { ...clip, shape })) return clip;
      const fallback = clip.play === undefined ? first : second;
      const legacy = clip.ignoreBeatmapSkin === undefined;
      const named = !legacy && (clip.skinId !== undefined || clip.skinName !== undefined);
      if (named) return clip;
      const { skinId: _id, skinName: _name, ...rest } = clip;
      return {
        ...rest,
        ...(fallback.skinId === undefined ? {} : { skinId: fallback.skinId }),
        ...(fallback.skinName === undefined ? {} : { skinName: fallback.skinName }),
        ignoreBeatmapSkin: legacy ? fallback.ignoreBeatmapSkin : (clip.ignoreBeatmapSkin ?? false),
      };
    });
    return { ...entry, clips };
  });
  return { ...tracks, video };
}
