/**
 * The skin of the mod icons in saved tracks. A layout preset names the skin (the library of
 * another computer has other ids); laying the tracks needs the skin's id in this library, which
 * `withSkinIds` gives each clip, once, before they are laid. A name the library has no skin of
 * leaves the clip with text badges and is told to the caller, each name once.
 */

import type { LayoutPresetElementClip, LayoutPresetTracks } from './preset-tracks.ts';

/** `tracks` with each saved element clip's `skinName` turned into the `skinId` of that skin, and the names no skin has. */
export function withSkinIds(
  tracks: Readonly<LayoutPresetTracks>,
  skinIdOf: (name: string) => string | null,
): { tracks: LayoutPresetTracks; missing: string[] } {
  const missing: string[] = [];
  const video = tracks.video.map((entry) => {
    if (!('clips' in entry)) return entry;
    const clips = entry.clips.map((clip): LayoutPresetElementClip => {
      const { skinName, ...rest } = clip;
      if (skinName === undefined) return rest;
      const skinId = skinIdOf(skinName);
      if (skinId !== null) return { ...rest, skinId };
      if (!missing.includes(skinName)) missing.push(skinName);
      return rest;
    });
    return { ...entry, clips };
  });
  return { tracks: { ...tracks, video }, missing };
}
