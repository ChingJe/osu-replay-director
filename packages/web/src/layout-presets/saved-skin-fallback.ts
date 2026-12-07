/**
 * The skin the saved skin elements of a layout preset that names none (one saved before they had a
 * skin of their own) are compared with: what the skin part of the same layout preset gives the
 * playfield clips, else the first playfield clip's of the project. Pure.
 */

import type { SkinInfo } from '@ord/core';
import { DEFAULT_PLAYFIELD_SEED, newPlayfieldSeed } from '@ord/core/edit';
import type { EditTimeline, SkinFallback } from '@ord/core/edit';
import type { LayoutPresetParts } from '@ord/core';

/** The skin saved skin elements of `saved` without one are compared with, in the project `timeline` and the library's `skins`. */
export function savedSkinFallback(
  saved: Readonly<LayoutPresetParts>,
  timeline: Readonly<EditTimeline>,
  skins: readonly SkinInfo[],
): SkinFallback {
  if (saved.skin !== undefined) {
    return { skinName: saved.skin.name, ignoreBeatmapSkin: saved.skin.gameplay.ignoreBeatmapSkin };
  }
  const own = newPlayfieldSeed(timeline, DEFAULT_PLAYFIELD_SEED).look;
  const name = skins.find((entry) => entry.id === own.skinId)?.name;
  return {
    ...(name === undefined ? {} : { skinName: name }),
    ignoreBeatmapSkin: own.ignoreBeatmapSkin,
  };
}
