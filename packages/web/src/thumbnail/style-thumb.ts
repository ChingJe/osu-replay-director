/**
 * The tile of a thumbnail style in the picker: the style as the pack draws it for the data,
 * the pictures and the theme of the thumbnail now, with the style's options when it is the style
 * in use and its defaults otherwise. Drawn by `StillPack` (once per picture; the rest comes from
 * its cache), so it shows what the pack really draws. While it is drawn, and when it cannot be,
 * the tile is blank.
 */

import { defaultOptions, resolveOptions, themeAfterStyleChange } from '@ord/core';
import type { StyleDefinition } from '@ord/core';
import { el } from '../dom.ts';
import { windowModIcons } from '../render/media/mod-icon-store.ts';
import { installedPacks } from '../render/pack/installed-packs.ts';
import type { ThumbnailScene } from './render.ts';
import { styleBitmap, styleRequest } from './style-layer.ts';

/** The picture's size, pixels: a 16:9 tile, twice what it is shown at. */
const SIZE = Object.freeze({ width: 320, height: 180 });

/**
 * What the tiles are drawn from: they are drawn again only when it changes. `arrivals` counts
 * the data and pictures read, `links` is the version of the style links.
 */
export function styleTilesKey(
  { design, data }: ThumbnailScene,
  arrivals: number,
  links: number,
): string {
  return JSON.stringify([
    design.styleId,
    design.options,
    data.values,
    data.mods,
    data.status,
    design.theme,
    design.player,
    design.skinId,
    windowModIcons().mark(design.skinId),
    arrivals,
    installedPacks().map((pack) => pack.sha256),
    links,
  ]);
}

/** The tile of `style`; `current` is the style in use (it is drawn with the design's options). */
export function thumbnailStyleTile(
  style: StyleDefinition,
  scene: ThumbnailScene,
  current: boolean,
): HTMLElement {
  const canvas = el('canvas', {
    attrs: { width: String(SIZE.width), height: String(SIZE.height) },
  });
  const tile = el(
    'div',
    { class: 'studio-scene-thumb studio-scene-thumb--still', attrs: { 'aria-hidden': 'true' } },
    [canvas],
  );
  const context = canvas.getContext('2d');
  if (context === null) return tile;
  const options = current
    ? resolveOptions(style.options, scene.design.options).values
    : defaultOptions(style.options);
  // The tile shows the thumbnail as choosing the style would make it: a style of a set in the
  // set's theme while the thumbnail's theme is unedited.
  const theme = current ? scene.design.theme : themeAfterStyleChange(scene.design.theme, style.id);
  const request = styleRequest(
    {
      ...scene,
      design: { ...scene.design, styleId: style.id, options, theme, styleHidden: false },
    },
    SIZE,
  );
  if (request === null) return tile;
  // A tile that is replaced while it waits for its turn (the picker is drawn again) is not drawn.
  void styleBitmap(request, () => canvas.isConnected, 'tile').then((picture) => {
    if (picture !== null) context.drawImage(picture, 0, 0);
  });
  return tile;
}
