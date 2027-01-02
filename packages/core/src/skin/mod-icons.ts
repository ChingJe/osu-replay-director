/**
 * The icons of mods in a skin: which file holds each mod's icon, and how an icon's transparent
 * edges are trimmed so that skins that leave different margins draw the same size. The skin's
 * own pictures are read by the renderer; what is here is what needs no picture to be decided.
 *
 * Only the icons of osu!standard's own mods exist in a skin (`selection-mod-<name>`); a mod that
 * only lazer has, and a mod written as more than its acronym (`DT(1.3x)`), have none.
 */

import { findSkinImageFile, SKIN_FOLDER_RULES } from './skin-files.ts';
import type { SkinImageFile } from './skin-files.ts';

/** The skin element that holds the icon of each mod, by the mod's acronym. */
export const MOD_ICON_ELEMENTS: Readonly<Record<string, string>> = Object.freeze({
  EZ: 'selection-mod-easy',
  NF: 'selection-mod-nofail',
  HT: 'selection-mod-halftime',
  HR: 'selection-mod-hardrock',
  SD: 'selection-mod-suddendeath',
  PF: 'selection-mod-perfect',
  DT: 'selection-mod-doubletime',
  NC: 'selection-mod-nightcore',
  HD: 'selection-mod-hidden',
  FL: 'selection-mod-flashlight',
  RX: 'selection-mod-relax',
  AP: 'selection-mod-relax2',
  SO: 'selection-mod-spunout',
  AT: 'selection-mod-autoplay',
  CN: 'selection-mod-cinema',
  SV2: 'selection-mod-scorev2',
  TP: 'selection-mod-target',
  TD: 'selection-mod-touchdevice',
});

/** The widest an icon is drawn, as its width over its height: a wider one is shrunk into a box of this shape. */
export const MAX_ICON_ASPECT = 2.1;

/** Pixels with an alpha of at most this (of 255) count as transparent when trimming. */
const TRANSPARENT_ALPHA = 16;

/** The file of the skin (`files`: a folder's file index) that holds the icon of `acronym`; null when it has none. */
export function modIconFile(
  files: Readonly<Record<string, string>>,
  acronym: string,
): SkinImageFile | null {
  if (!Object.hasOwn(MOD_ICON_ELEMENTS, acronym)) return null;
  return findSkinImageFile(files, MOD_ICON_ELEMENTS[acronym]!, SKIN_FOLDER_RULES);
}

/** Every mod icon the skin has, in the order of the acronyms. */
export function modIconFiles(
  files: Readonly<Record<string, string>>,
): { acronym: string; file: SkinImageFile }[] {
  const found: { acronym: string; file: SkinImageFile }[] = [];
  for (const acronym of Object.keys(MOD_ICON_ELEMENTS).sort()) {
    const file = modIconFile(files, acronym);
    if (file !== null) found.push({ acronym, file });
  }
  return found;
}

/** A box in a picture, in pixels. */
export interface PixelBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The box of the pixels of an RGBA picture (`rgba`, `width` × `height`) that are not transparent;
 * null when the whole picture is, which is no icon.
 */
export function trimBounds(
  rgba: Readonly<Uint8ClampedArray | Uint8Array>,
  width: number,
  height: number,
  faintest = TRANSPARENT_ALPHA,
): PixelBounds | null {
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3]! <= faintest) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  if (right < 0) return null;
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** The width of a trimmed icon over its height, at most {@link MAX_ICON_ASPECT}. */
export function iconAspect(bounds: Readonly<PixelBounds>): number {
  return Math.min(bounds.width / bounds.height, MAX_ICON_ASPECT);
}
