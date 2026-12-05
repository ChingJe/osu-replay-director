/**
 * The mod icons of the skins the clips of a window draw them from. A clip with a `skinId` shows
 * each mod with the icon of that skin (`selection-mod-*`, see core's `mod-icons.ts`); the store
 * loads, per skin, only those pictures (nothing else of the skin), trims their transparent edges
 * and keeps one texture for each. The skins held are bounded: the one used longest ago is let go
 * of first, its textures destroyed.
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
export const MOD_ICON_SKINS_HELD = 8;

/** A picture read for trimming: its pixels, and the texture of a part of it. */
export interface DecodedIcon {
  readonly rgba: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  /** The texture of `bounds` of the picture, which holds nothing else of it. */
  crop(bounds: Readonly<PixelBounds>): Promise<Texture>;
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
        if (bounds === null) return;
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
export const BROWSER_MOD_ICON_IO: ModIconIo = {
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

  private entry(skinId: string): Held {
    let entry = this.held.get(skinId);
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
          if (this.held.get(skinId) === created) for (const listener of this.listeners) listener();
        }),
    };
    this.held.set(skinId, created);
    while (this.held.size > this.limit) {
      const [oldest] = this.held.keys();
      if (oldest === undefined) break;
      this.release(oldest);
    }
    return created;
  }

  private release(skinId: string): void {
    const entry = this.held.get(skinId);
    this.held.delete(skinId);
    if (entry?.icons == null) return;
    for (const { texture } of entry.icons.values()) texture.destroy(false);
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
