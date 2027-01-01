/**
 * The skin the saved skin elements of a layout preset that names none (one saved before they had a
 * skin of their own) are compared with: what the skin part of the same layout preset gives the
 * playfield clips, else the first playfield clip's of the project. Pure.
 */

import type { SkinInfo } from '@ord/core';
import { DEFAULT_PLAYFIELD_SEED, newPlayfieldSeed } from '@ord/core/edit';
import type { EditTimeline, PlayNumber, SkinFallback } from '@ord/core/edit';
import type { LayoutPresetParts } from '@ord/core';
import { skinFromParts } from './layout-preset-look.ts';

/**
 * The skin saved skin elements of `saved` without one are compared with, in the project `timeline`
 * and the library's `skins`. It is named as the library names the skin the clips are given (the
 * skin part's name may be written in another case, or name a skin the library lacks: the default
 * skin is given then), which is how the project's clips are named when they are compared.
 */
export function savedSkinFallback(
  saved: Readonly<LayoutPresetParts>,
  timeline: Readonly<EditTimeline>,
  skins: readonly SkinInfo[],
  play?: PlayNumber,
): SkinFallback {
  const given = skinFromParts(saved, skins)?.skin;
  const { skinId, ignoreBeatmapSkin } =
    (play === 2 ? given?.secondSeed : given?.seed)?.look ??
    newPlayfieldSeed(timeline, DEFAULT_PLAYFIELD_SEED, play).look;
  const name = skins.find((entry) => entry.id === skinId)?.name;
  return { ...(name === undefined ? {} : { skinName: name }), ignoreBeatmapSkin };
}
