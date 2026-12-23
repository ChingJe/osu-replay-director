/**
 * The skin of the mod icons in saved tracks. A layout preset names the skin (the library of
 * another computer has other ids); laying the tracks needs the skin's id in this library, which
 * `withSkinIds` gives each clip, once, before they are laid. A name the library has no skin of
 * leaves the clip with text badges and is told to the caller, each name once.
 */

import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { clipDrawsSkin } from '../styles/skin-reads.ts';
import type { LayoutPresetElementClip, LayoutPresetTracks } from './preset-tracks.ts';

/**
 * `tracks` with each saved element clip's `skinName` turned into the `skinId` of that skin, and the
 * names no skin has: `missing` for clips that draw mod icons (they draw text badges), and
 * `missingElements` for clips that draw the skin's images in `styles` (they take the fallback skin,
 * see `withSkinFallback`). A name is in a list once.
 */
export function withSkinIds(
  tracks: Readonly<LayoutPresetTracks>,
  skinIdOf: (name: string) => string | null,
  styles: StyleRegistry = BUILTIN_STYLES,
): { tracks: LayoutPresetTracks; missing: string[]; missingElements: string[] } {
  const missing: string[] = [];
  const missingElements: string[] = [];
  const video = tracks.video.map((entry) => {
    if (!('clips' in entry)) return entry;
    const clips = entry.clips.map((clip): LayoutPresetElementClip => {
      const { skinName, ...rest } = clip;
      if (skinName === undefined) return rest;
      const skinId = skinIdOf(skinName);
      if (skinId !== null) return { ...rest, skinId };
      const list = clipDrawsSkin(styles, clip) ? missingElements : missing;
      if (!list.includes(skinName)) list.push(skinName);
      return rest;
    });
    return { ...entry, clips };
  });
  return { tracks: { ...tracks, video }, missing, missingElements };
}

/**
 * `tracks` whose clips that draw the images of the skin called `name` name no skin, and so take that
 * of the video they are laid on (see `withSkinFallback`). A clip in another skin keeps it.
 */
export function withoutSkin(
  tracks: Readonly<LayoutPresetTracks>,
  name: string,
  styles: StyleRegistry = BUILTIN_STYLES,
): LayoutPresetTracks {
  const wanted = name.toLowerCase();
  const video = tracks.video.map((entry) => {
    if (!('clips' in entry)) return entry;
    const clips = entry.clips.map((clip): LayoutPresetElementClip => {
      if (clip.skinName?.toLowerCase() !== wanted || !clipDrawsSkin(styles, clip)) return clip;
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
 * `tracks` with the skin of the saved element clips that draw the skin's images (`clipDrawsSkin`)
 * made whole: a clip a version before the skin elements had their own skin saved (it has no
 * `ignoreBeatmapSkin`) takes `fallback` as it is, whatever skin it names; one that has a switch but
 * no skin (its skin is not in the library) takes the fallback's skin. This is what a layout preset
 * without a skin of its own for those clips means: the skin its playfield clips get.
 */
export function withSkinFallback(
  tracks: Readonly<LayoutPresetTracks>,
  fallback: Readonly<SkinFallback>,
  styles: StyleRegistry = BUILTIN_STYLES,
): LayoutPresetTracks {
  const video = tracks.video.map((entry) => {
    if (!('clips' in entry)) return entry;
    const clips = entry.clips.map((clip): LayoutPresetElementClip => {
      if (!clipDrawsSkin(styles, clip)) return clip;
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
