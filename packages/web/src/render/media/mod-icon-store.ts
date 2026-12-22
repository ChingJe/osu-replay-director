/**
 * The mod icons of the skins the clips of a window draw them from. A clip with a `skinId` shows
 * each mod with the icon of that skin (`selection-mod-*`, see core's `mod-icons.ts`); the store
 * loads, per skin, only those pictures (nothing else of the skin), trims their transparent edges
 * and keeps one texture for each. The skins held are bounded, but never those an element draws
 * from (`hold`): a skin that is let go of is one nothing uses, and the one used longest ago goes
 * first, its textures destroyed (also when it is let go of while still loading). A project that
 * uses more skins than the bound keeps them all while it is open.
 *
 * What a skin has is known only once it is loaded: until then a mod has no icon (the style draws
 * its text badge) and the listeners are told when the icons are there. An export waits for them
 * first (`ready`), so that a frame never depends on how fast a skin loaded.
 */

import { ImageSource, Texture } from 'pixi.js';
import { iconAspect, modIconFiles, modIconRef, parseModIconId, trimBounds } from '@ord/core';
import type { ImageRef, ModIcon, ModIconLookup, PixelBounds, SkinManifest } from '@ord/core';
import { call } from '../../ipc.ts';
import { skinFileUrl } from '../../library/files.ts';
import type { DrawablePicture } from '../pack/pack-node-view.ts';

/** How many skins' icons are held at once. */
const MOD_ICON_SKINS_HELD = 8;

/** A picture read for trimming: its pixels, and the texture of a part of it. */
export interface DecodedIcon {
  readonly rgba: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  /** The texture of `bounds` of the picture, which holds nothing else of it. */
  crop(bounds: Readonly<PixelBounds>): Promise<Texture>;
  /** Lets go of the picture when no texture is made of it (a picture with nothing in it). */
  discard(): void;
}

/** How the icons of a skin are read (the browser's by default; tests pass fakes). */
export interface ModIconIo {
  /** The skin's manifest. */
  manifest(skinId: string): Promise<SkinManifest>;
  /** The bytes at `url`; null when there is no such file. */
  fetch(url: string): Promise<Uint8Array | null>;
  decode(bytes: Uint8Array): Promise<DecodedIcon>;
}

/** An icon as drawn: its trimmed texture and its width over its height. */
export interface LoadedModIcon {
  readonly texture: Texture;
  readonly aspect: number;
  /** What its pixels take in memory. */
  readonly bytes: number;
}

/**
 * The icons a skin has, by the mods' acronyms. Only the files of the mod icons are fetched. A
 * picture that cannot be read, or has nothing in it but transparency, is no icon.
 */
export async function loadModIcons(
  manifest: Readonly<SkinManifest>,
  io: Pick<ModIconIo, 'fetch' | 'decode'>,
): Promise<Map<string, LoadedModIcon>> {
  const icons = new Map<string, LoadedModIcon>();
  await Promise.all(
    modIconFiles(manifest.files).map(async ({ acronym, file }) => {
      try {
        const bytes = await io.fetch(skinFileUrl(manifest.id, file.path));
        if (bytes === null) return;
        const picture = await io.decode(bytes);
        const bounds = trimBounds(picture.rgba, picture.width, picture.height);
        if (bounds === null) {
          picture.discard();
          return;
        }
        icons.set(acronym, {
          texture: await picture.crop(bounds),
          aspect: iconAspect(bounds),
          bytes: bounds.width * bounds.height * 4,
        });
      } catch {
        // A file that cannot be read leaves the mod with its text badge.
      }
    }),
  );
  return icons;
}

/** The browser's way of reading the icons. */
const BROWSER_MOD_ICON_IO: ModIconIo = {
  manifest: (id) => call('library.skinManifest', { id }),
  async fetch(url) {
    const response = await fetch(url);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`HTTP ${response.status} for a skin file`);
    return new Uint8Array(await response.arrayBuffer());
  },
  async decode(bytes) {
    const bitmap = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>]));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (context === null) throw new Error('A canvas could not be made to trim a mod icon.');
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    return {
      rgba: data,
      width: bitmap.width,
      height: bitmap.height,
      discard: () => bitmap.close(),
      crop: async (bounds) => {
        const part = await createImageBitmap(
          bitmap,
          bounds.x,
          bounds.y,
          bounds.width,
          bounds.height,
        );
        bitmap.close();
        const source = new ImageSource({
          resource: part,
          alphaMode: 'premultiply-alpha-on-upload',
          scaleMode: 'linear',
          // An icon is drawn a good deal smaller than a skin's own picture: smooth sampling.
          autoGenerateMipmaps: true,
          autoGarbageCollect: false,
        });
        return new Texture({ source });
      },
    };
  },
};

interface Held {
  /** Loading until the icons are known; `null` icons: the skin could not be read. */
  readonly loaded: Promise<void>;
  icons: Map<string, LoadedModIcon> | null;
  settled: boolean;
}

export class ModIconStore {
  private readonly io: ModIconIo;
  private readonly limit: number;
  /** The skins held, the one used longest ago first. */
  private readonly held = new Map<string, Held>();
  private readonly listeners = new Set<() => void>();

  constructor(io: ModIconIo = BROWSER_MOD_ICON_IO, limit: number = MOD_ICON_SKINS_HELD) {
    this.io = io;
    this.limit = limit;
  }

  /** Calls `listener` whenever icons have been loaded; returns the way to stop. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** How many elements draw from each skin now: those skins are not let go of. */
  private readonly pins = new Map<string, number>();

  /**
   * Starts loading skin `skinId` (if it is not) and keeps it for as long as the element that draws
   * from it lives; returns the call that lets it go (once).
   */
  hold(skinId: string): () => void {
    this.pins.set(skinId, (this.pins.get(skinId) ?? 0) + 1);
    this.entry(skinId);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const left = (this.pins.get(skinId) ?? 1) - 1;
      if (left <= 0) this.pins.delete(skinId);
      else this.pins.set(skinId, left);
      this.trim();
    };
  }

  /** Reads the icons of `skinId` again when none came of the last read (its files were away). */
  readAgain(skinId: string): void {
    const entry = this.held.get(skinId);
    if (entry === undefined || (entry.icons?.size ?? 0) > 0) return;
    this.release(skinId);
    if (this.pins.has(skinId)) this.entry(skinId);
  }

  private entry(skinId: string): Held {
    const entry = this.held.get(skinId);
    if (entry !== undefined) {
      // Used again: it is the latest used.
      this.held.delete(skinId);
      this.held.set(skinId, entry);
      return entry;
    }
    const created: Held = {
      icons: null,
      settled: false,
      loaded: this.io
        .manifest(skinId)
        .then((manifest) => loadModIcons(manifest, this.io))
        .then(
          (icons) => {
            created.icons = icons;
          },
          () => undefined,
        )
        .then(() => {
          created.settled = true;
          if (this.held.get(skinId) === created) {
            for (const listener of this.listeners) listener();
          } else {
            // Let go of while it was loading: nothing will draw these.
            this.destroyIcons(created);
          }
        }),
    };
    this.held.set(skinId, created);
    this.trim();
    return created;
  }

  /** Lets go of the skins nothing draws from, the one used longest ago first, while there are more than the bound. */
  private trim(): void {
    for (const skinId of [...this.held.keys()]) {
      if (this.held.size <= this.limit) break;
      if (!this.pins.has(skinId)) this.release(skinId);
    }
  }

  private release(skinId: string): void {
    const entry = this.held.get(skinId);
    this.held.delete(skinId);
    if (entry !== undefined) this.destroyIcons(entry);
  }

  private destroyIcons(entry: Held): void {
    for (const { texture } of entry.icons?.values() ?? []) texture.destroy(true);
    entry.icons = null;
  }

  /** The icons of skin `skinId`: loaded on the first ask; a mod has none while they load. */
  lookup(skinId: string): ModIconLookup {
    const entry = this.entry(skinId);
    return (acronym) => {
      const icon = entry.icons?.get(acronym);
      return icon === undefined
        ? null
        : ({ image: modIconRef(skinId, acronym), aspect: icon.aspect } satisfies ModIcon);
    };
  }

  /**
   * Whether the skin has any mod icon; null while it is loading (or could not be read at all).
   */
  hasIcons(skinId: string): boolean | null {
    const entry = this.entry(skinId);
    return entry.settled && entry.icons !== null ? entry.icons.size > 0 : null;
  }

  /**
   * What a choice of skin has, for the `data-icons` attribute of the controls that make the
   * choice (the tests wait on it): `text` for no skin (the text badges), `loading` while the
   * skin's icons are read, then `some` or `none`.
   */
  mark(skinId: string | null | undefined): 'text' | 'loading' | 'some' | 'none' {
    if (skinId === undefined || skinId === null) return 'text';
    const has = this.hasIcons(skinId);
    return has === null ? 'loading' : has ? 'some' : 'none';
  }

  /** Settles when the icons of every skin in `skinIds` are loaded (or could not be). */
  async ready(skinIds: Iterable<string>): Promise<void> {
    await Promise.all([...skinIds].map((id) => this.entry(id).loaded));
  }

  /** The picture of the icon `ref` names (`modIcon` source); null while it loads or when the skin has none. */
  picture(ref: Readonly<ImageRef>): DrawablePicture | null {
    const parsed = ref.source === 'modIcon' ? parseModIconId(ref.id) : null;
    if (parsed === null) return null;
    const texture = this.held.get(parsed.skinId)?.icons?.get(parsed.acronym)?.texture;
    return texture === undefined ? null : { texture, slice: null };
  }

  /**
   * The icon of `acronym` in skin `skinId` as a picture a 2-D canvas draws (the trimmed bitmap the
   * texture is made of), with its width over its height; null while the skin loads or when it has
   * none for the mod. For the thumbnail's own layers, which are drawn by Canvas 2D.
   */
  canvasIcon(
    skinId: string,
    acronym: string,
  ): { readonly image: CanvasImageSource; readonly aspect: number } | null {
    const icon = this.held.get(skinId)?.icons?.get(acronym);
    if (icon === undefined) return null;
    // The icon's texture is made of one bitmap that holds nothing but the trimmed icon (see
    // `crop`); a skin read by a test's fake has no such resource and has no canvas icon.
    const resource: unknown = icon.texture.source.resource;
    return typeof ImageBitmap !== 'undefined' && resource instanceof ImageBitmap
      ? { image: resource, aspect: icon.aspect }
      : null;
  }

  /** What the icons of skin `skinId` take in memory, bytes; 0 for a skin not held. */
  bytesOf(skinId: string): number {
    let bytes = 0;
    for (const icon of this.held.get(skinId)?.icons?.values() ?? []) bytes += icon.bytes;
    return bytes;
  }

  /** The skins held. */
  skins(): string[] {
    return [...this.held.keys()];
  }
}

let shared: ModIconStore | null = null;

/** The window's icons: the one store every element of the window draws them from. */
export function windowModIcons(): ModIconStore {
  shared ??= new ModIconStore();
  return shared;
}
