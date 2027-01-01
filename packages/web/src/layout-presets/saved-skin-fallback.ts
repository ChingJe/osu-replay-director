/**
 * The skin that saved skin elements without one of their own (saved before they had one) are compared
 * with: that of the skin part, else of the first playfield clip of their play in the project.
 */

import type { SkinInfo } from '@ord/core';
import { DEFAULT_PLAYFIELD_SEED, newPlayfieldSeed } from '@ord/core/edit';
import type { EditTimeline, PlayNumber, SkinFallback } from '@ord/core/edit';
import type { LayoutPresetParts } from '@ord/core';
import { skinFromParts } from './layout-preset-look.ts';

/**
 * It is named as the library names the skin the clips of `play` are given (the skin part may write it
 * in another case, or name one the library lacks), as the project's clips are when they are compared.
 */
export function savedSkinFallback(
  saved: Readonly<LayoutPresetParts>,
  timeline: Readonly<EditTimeline>,
  skins: readonly SkinInfo[],
  play: PlayNumber,
): SkinFallback {
  const given = skinFromParts(saved, skins)?.skin;
  const { skinId, ignoreBeatmapSkin } =
    (play === 2 ? given?.secondSeed : given?.seed)?.look ??
    newPlayfieldSeed(timeline, DEFAULT_PLAYFIELD_SEED, play).look;
  const name = skins.find((entry) => entry.id === skinId)?.name;
  return { skinId, ...(name === undefined ? {} : { skinName: name }), ignoreBeatmapSkin };
}
