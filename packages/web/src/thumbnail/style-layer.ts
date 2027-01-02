/**
 * The picture a thumbnail's style draws under the user's layers: the style pack (built in or
 * installed) of the design, drawn by `StillPack` with the values the thumbnail's data gives
 * (`thumbnailValues`), the theme and the pictures the thumbnail shows. The same design, data,
 * theme and pictures give the same pixels at a size, wherever and however often it is drawn.
 */

import { Texture } from 'pixi.js';
import { THUMBNAIL_TYPE, resolveThumbnailStyle, thumbnailValues } from '@ord/core';
import type { ImageRef, StyleWarning, Value } from '@ord/core';
import { windowModIcons } from '../render/media/mod-icon-store.ts';
import { currentStyles, packSourceOf } from '../render/pack/installed-packs.ts';
import { packFailure } from '../render/pack/undrawn.ts';
import { fillTemplates, liveTemplates } from '../render/pack/pack-params.ts';
import type { PackSource } from '../render/pack/pack-resources.ts';
import { stillPack } from '../render/pack/still-pack.ts';
import type { StillPictures, StillRequest } from '../render/pack/still-pack.ts';
import { loadThumbnailFonts } from './fonts.ts';
import type { Picture } from './render-shapes.ts';
import { shownAvatar } from './shown-avatar.ts';
import type { ThumbnailPictures, ThumbnailScene } from './render.ts';

/** The pack of the thumbnail style `styleId`: a built-in one or an installed one. */
export function thumbnailPackOf(styleId: string): PackSource | undefined {
  const pack = packSourceOf(styleId);
  return pack?.manifest.type === THUMBNAIL_TYPE ? pack : undefined;
}

/** The ids of pictures, so that a picture is known by what it is, not by its place. */
const IDS = new WeakMap<object, number>();
let made = 0;

function idOf(picture: Picture | null): string {
  if (picture === null) return '-';
  let id = IDS.get(picture);
  if (id === undefined) {
    id = made++;
    IDS.set(picture, id);
  }
  return String(id);
}

/** The pictures of a thumbnail as the pack reads them: its avatar, background and library files. */
function stillPictures(pictures: ThumbnailPictures): StillPictures {
  const textures: Texture[] = [];
  const textureOf = (picture: Picture | null): { texture: Texture; slice: null } | null => {
    if (picture === null) return null;
    const texture = Texture.from(picture);
    textures.push(texture);
    return { texture, slice: null };
  };
  const identity = [
    idOf(pictures.avatar),
    idOf(pictures.background),
    ...[...pictures.assets].map(([hash, picture]) => `${hash}=${idOf(picture)}`).sort(),
  ].join('|');
  return {
    identity,
    of: (ref: ImageRef) => {
      if (ref.source === 'avatar') return textureOf(pictures.avatar);
      if (ref.source === 'beatmap') return textureOf(pictures.background);
      if (ref.source === 'library') return textureOf(pictures.assets.get(ref.id) ?? null);
      // The skin's mod icons are the window's, shared and not this request's to destroy.
      if (ref.source === 'modIcon') return windowModIcons().picture(ref);
      return null;
    },
    release: () => {
      for (const texture of textures) texture.destroy(true);
      textures.length = 0;
    },
  };
}

/** What the pack reads of `scene`: the thumbnail's values and the two pictures it may show. */
function valuesOf(scene: ThumbnailScene): Map<string, Value> {
  // The thumbnail's own skin: a mod it has an icon for is drawn as the icon (once it is loaded).
  const { skinId } = scene.design;
  const values = thumbnailValues(
    scene.data,
    skinId === undefined ? null : windowModIcons().lookup(skinId),
  );
  const { pictures } = scene;
  // The picture the design chose in place of the website's avatar, with its framing.
  const { picture, frame, sha256 } = shownAvatar(scene.design, pictures);
  values.set(
    'player.avatar',
    picture === null
      ? null
      : sha256 === null || frame === null
        ? { kind: 'image', source: 'avatar', id: 'avatar' }
        : { kind: 'image', source: 'library', id: sha256, frame },
  );
  values.set(
    'beatmap.background',
    pictures.background === null ? null : { kind: 'image', source: 'beatmap', id: 'background' },
  );
  return values;
}

/**
 * The style `scene`'s design names, as it is drawn now: the style it has, or the default's when
 * its pack is not installed (`warning` says so).
 */
export function resolvedStyle(scene: Pick<ThumbnailScene, 'design'>): {
  styleId: string;
  options: ThumbnailScene['design']['options'];
  warning: StyleWarning | null;
} {
  const { design, warning } = resolveThumbnailStyle(scene.design, currentStyles());
  return { styleId: design.styleId, options: design.options, warning };
}

/**
 * The request for the picture of `scene`'s style at `size` pixels; null when there is none to
 * draw (the style is hidden, or no pack is found for it).
 */
export function styleRequest(
  scene: ThumbnailScene,
  size: { readonly width: number; readonly height: number },
): StillRequest | null {
  if (scene.design.styleHidden) return null;
  const { styleId, options } = resolvedStyle(scene);
  const pack = thumbnailPackOf(styleId);
  if (pack === undefined) return null;
  const values = valuesOf(scene);
  const live = liveTemplates(pack.manifest, options);
  return {
    pack,
    options,
    theme: scene.design.theme,
    pictures: stillPictures(scene.pictures),
    fill: (frame) => {
      frame.values = values;
      frame.time = 0;
      fillTemplates(frame.params as Map<string, Value>, live, scene.data.values);
    },
    inputs: { values: [...values], texts: scene.data.values },
    size,
  };
}

/** A thumbnail's style that draws nothing, where a file is being made. */
export class ThumbnailStyleUndrawn extends Error {
  override name = 'ThumbnailStyleUndrawn';
  readonly reason: string;

  constructor(style: string, reason: string) {
    super(`The thumbnail style ${style} is not drawn: ${reason}.`);
    this.reason = reason;
  }
}

/**
 * The picture of `request` (see `StillPack.picture`), once the shipped fonts are loaded: a picture
 * drawn before them would be kept, in the fallback font, for every later request. Null when the
 * style could not be drawn. The pack's own failure is warned about once and not tried again at
 * that size (each canvas draw and each tile would run the failing pack again) until it is another
 * pack (another hash) or {@link forgetFailedStyles} is called; the thumbnail is then its layers
 * on black. A failure of the fonts is not the pack's: it is warned about and tried again. `use`
 * says what the picture is for: the editor's canvas and the picker's tile each keep why their
 * last picture of the pack shows nothing of it, whatever its size.
 *
 * An export (`use` 'export') does not use the memory of failures and throws a failure, so that a
 * file is never made without the style the user chose.
 */
export async function styleBitmap(
  request: StillRequest,
  wanted: () => boolean,
  use: 'canvas' | 'tile' | 'export' = 'canvas',
): Promise<ImageBitmap | null> {
  const strict = use === 'export';
  const { width, height } = request.size;
  const pack = packKey(request.pack);
  const key = `${pack}@${width}x${height}`;
  const surface = `${pack}@${use}`;
  const known = failed.get(key);
  if (!strict && known !== undefined) {
    note(surface, known);
    return null;
  }
  try {
    await loadThumbnailFonts();
  } catch (error) {
    if (strict) throw error;
    console.warn('The thumbnail fonts could not be loaded.', error);
    return null;
  }
  try {
    const picture = await stillPack().picture(request, wanted);
    const failure = picture === null ? null : stillPack().failureOf(picture);
    if (strict && failure !== null) {
      throw new ThumbnailStyleUndrawn(request.pack.manifest.name, failure.reason);
    }
    if (!strict && picture !== null) note(surface, failure?.reason ?? null);
    return picture;
  } catch (error) {
    if (strict) throw error;
    const { reason } = packFailure(request.pack.manifest.id, error);
    failed.set(key, reason);
    note(surface, reason);
    console.warn(`The thumbnail style ${request.pack.manifest.id} could not be drawn.`, error);
    return null;
  }
}

function packKey(pack: PackSource): string {
  return `${pack.manifest.id}@${pack.sha256 ?? 'built-in'}`;
}

/** Why the packs that could not be drawn failed, by id, hash and size. */
const failed = new Map<string, string>();
/** Why the last picture of a pack, by id, hash and use, shows nothing of it. */
const undrawn = new Map<string, string>();
const watchers = new Set<() => void>();

function note(key: string, reason: string | null): void {
  if ((undrawn.get(key) ?? null) === reason) return;
  if (reason === null) undrawn.delete(key);
  else undrawn.set(key, reason);
  for (const watcher of watchers) watcher();
}

/** Calls `watcher` whenever what {@link undrawnStyleLine} says may have changed; returns the stop. */
export function watchUndrawnStyles(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}

/** The line about the style `scene` is drawn in when the editor could not draw it; null: it drew. */
export function undrawnStyleLine(scene: Pick<ThumbnailScene, 'design'>): string | null {
  if (scene.design.styleHidden) return null;
  const pack = thumbnailPackOf(resolvedStyle(scene).styleId);
  if (pack === undefined) return null;
  const of = packKey(pack);
  const reason = undrawn.get(`${of}@canvas`) ?? undrawn.get(`${of}@tile`);
  return reason === undefined ? null : `Not drawn: ${reason}.`;
}

/** Lets the styles that failed be tried again (the workspace was opened again). */
export function forgetFailedStyles(): void {
  failed.clear();
  if (undrawn.size === 0) return;
  undrawn.clear();
  for (const watcher of watchers) watcher();
}
