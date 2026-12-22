/** Which pictures a thumbnail draws: its style's and those of the layers that are not hidden. */

import {
  jobAssetHashes,
  readsBackground,
  shownPictureReads,
  thumbnailAssetHashes,
} from '@ord/core';
import type { ThumbnailDesign, ThumbnailElement } from '@ord/core';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { resolvedStyle, thumbnailPackOf } from './style-layer.ts';

export interface ShownPictures {
  readonly background: boolean;
  /** The website's picture of the player, not one the user chose in its place. */
  readonly avatar: boolean;
  /** Files of the asset folder. */
  readonly hashes: ReadonlySet<string>;
}

function drawsAvatar(layer: Readonly<ThumbnailElement>): boolean {
  switch (layer.type) {
    case 'image':
      return layer.source === 'avatar';
    case 'text':
    case 'rect':
    case 'badge':
    case 'mods':
      return false;
  }
}

export function shownPictures(design: Readonly<ThumbnailDesign>): ShownPictures {
  const { styleId, options } = resolvedStyle({ design });
  const manifest = design.styleHidden ? undefined : thumbnailPackOf(styleId)?.manifest;
  const layers = design.layers.filter((layer) => !layer.hidden);
  const player =
    (manifest !== undefined && shownPictureReads(manifest, options).player) ||
    layers.some(drawsAvatar);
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
