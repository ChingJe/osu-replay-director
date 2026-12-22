/** Which pictures a thumbnail draws: its style's and those of the layers that are not hidden. */

import {
  jobAssetHashes,
  readsBackground,
  shownPictureReads,
  thumbnailAssetHashes,
} from '@ord/core';
import type { ThumbnailDesign } from '@ord/core';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { resolvedStyle, thumbnailPackOf } from './style-layer.ts';

export interface ShownPictures {
  readonly background: boolean;
  /** The website's picture of the player, not one the user chose in its place. */
  readonly avatar: boolean;
  /** Files of the asset folder. */
  readonly hashes: ReadonlySet<string>;
}

export function shownPictures(design: Readonly<ThumbnailDesign>): ShownPictures {
  const { styleId, options } = resolvedStyle({ design });
  const manifest = design.styleHidden ? undefined : thumbnailPackOf(styleId)?.manifest;
  const layers = design.layers.filter((layer) => !layer.hidden);
  const player =
    (manifest !== undefined && shownPictureReads(manifest, options).player) ||
    layers.some((layer) => layer.type === 'image' && layer.source === 'avatar');
  const { player: chosen, ...others } = design;
  const drawn = { ...others, layers, ...(player && chosen ? { player: chosen } : {}) };
  return {
    background: manifest !== undefined && readsBackground(manifest),
    avatar: player && chosen?.avatar === undefined,
    hashes: new Set([
      ...thumbnailAssetHashes(drawn),
      ...(manifest === undefined
        ? []
        : jobAssetHashes({ thumb: { ...design, styleId, options } }, currentStyles())),
    ]),
  };
}
