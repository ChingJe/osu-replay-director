/**
 * The pictures and fonts of one installed style pack, loaded once per window from
 * `ord://style/<sha256>/…`: its images become textures, its fonts are added to the page under
 * names of their own (the pack's hash and its family), so that no pack's font can replace
 * another's or a shipped one. An element draws nothing until `ready`, so the first frame has the
 * fonts the text is measured with (a pack cannot use system fonts).
 *
 * A font that fails to load is not an error of the pack: its text falls back to the body font of
 * the theme, with a warning, and every machine that fails the same way draws the same.
 */

import { ImageSource, Texture } from 'pixi.js';
import type { StylePackManifest } from '@ord/core';

/** A font of the pack as the page knows it. */
export interface LoadedFont {
  /** The CSS family the face is added under. */
  readonly family: string;
}

/** One image of the pack with its nine-slice borders, if it has any. */
export interface LoadedImage {
  readonly texture: Texture;
  /** Top, right, bottom, left, in source pixels. */
  readonly slice: readonly [number, number, number, number] | null;
}

/**
 * A pack to draw: its manifest, and the SHA-256 of the archive its images and fonts are read
 * from. The application's own packs come with none (`null`): they ship no files.
 */
export interface PackSource {
  readonly manifest: StylePackManifest;
  readonly sha256: string | null;
}

/** What `loaded` keeps a pack's resources under. */
const keyOf = (pack: Readonly<PackSource>): string => pack.sha256 ?? `builtin:${pack.manifest.id}`;

export class PackResources {
  readonly key: string;
  /** Settles when every image and font has loaded or failed. */
  readonly ready: Promise<void>;
  loaded = false;
  readonly images = new Map<string, LoadedImage>();
  /** By the font's id in the pack; a font that failed is missing. */
  readonly fonts = new Map<string, LoadedFont>();
  /** What could not be loaded, as sentences (a failed font draws in the theme's body font). */
  readonly problems: string[] = [];
  /** The files the store no longer has (a pack removed since a job was queued), by name. */
  readonly missing: string[] = [];
  /** The elements drawing from these resources, and whether the pack is no longer installed. */
  #users = 0;
  #retired = false;
  #disposed = false;
  readonly #faces: FontFace[] = [];
  readonly #bitmaps: ImageBitmap[] = [];

  constructor(pack: Readonly<PackSource>, warn: (message: string) => void) {
    this.key = keyOf(pack);
    const report = (message: string): void => {
      this.problems.push(message);
      warn(message);
    };
    this.ready = this.#load(pack, report).finally(() => {
      this.loaded = true;
    });
  }

  async #load(pack: Readonly<PackSource>, warn: (message: string) => void): Promise<void> {
    const { manifest, sha256 } = pack;
    if (sha256 === null) return;
    const url = (file: string): string => `ord://style/${sha256}/${file}`;
    const work: Promise<void>[] = [];
    for (const [id, asset] of Object.entries(manifest.assets ?? {})) {
      work.push(
        (async () => {
          try {
            const response = await fetch(url(asset.file));
            if (response.status === 404) this.missing.push(asset.file);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const bitmap = await createImageBitmap(await response.blob());
            this.#bitmaps.push(bitmap);
            const texture = new Texture({
              source: new ImageSource({
                resource: bitmap,
                alphaMode: 'premultiply-alpha-on-upload',
                scaleMode: 'linear',
                autoGarbageCollect: false,
              }),
            });
            this.images.set(id, { texture, slice: asset.slice ?? null });
          } catch (error) {
            warn(
              `The image ${id} of the style pack ${manifest.id} could not be loaded: ${String(error)}`,
            );
          }
        })(),
      );
    }
    for (const [id, font] of Object.entries(manifest.fonts ?? {})) {
      work.push(
        (async () => {
          const family = `ord-${sha256.slice(0, 12)}-${font.family}`;
          try {
            const response = await fetch(url(font.file));
            if (response.status === 404) this.missing.push(font.file);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const face = new FontFace(family, await response.arrayBuffer(), {
              weight: String(font.weight ?? 400),
              style: font.style ?? 'normal',
            });
            await face.load();
            document.fonts.add(face);
            this.#faces.push(face);
            this.fonts.set(id, { family });
          } catch (error) {
            warn(
              `The font ${id} of the style pack ${manifest.id} could not be loaded; its text is drawn in the theme's body font: ${String(error)}`,
            );
          }
        })(),
      );
    }
    await Promise.all(work);
    // The pack went while it loaded: nothing is left to draw from it.
    if (this.#retired && this.#users === 0) this.dispose();
  }

  /** An element starts drawing from the resources. */
  acquire(): void {
    this.#users++;
  }

  /** An element stops; the resources of a pack that is no longer installed go with the last. */
  release(): void {
    this.#users--;
    if (this.#retired && this.#users <= 0 && this.loaded) this.dispose();
  }

  /** Marks the pack as no longer installed (or installed again). */
  retire(retired: boolean): void {
    this.#retired = retired;
    if (retired && this.#users <= 0 && this.loaded) this.dispose();
  }

  /** Frees the textures, bitmaps and fonts, and forgets the entry. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const { texture } of this.images.values()) texture.destroy(true);
    for (const bitmap of this.#bitmaps) bitmap.close();
    for (const face of this.#faces) document.fonts.delete(face);
    this.images.clear();
    this.fonts.clear();
    if (loaded.get(this.key) === this) loaded.delete(this.key);
  }
}

const loaded = new Map<string, PackResources>();
const warned = new Set<string>();

function warnOnce(message: string): void {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(message);
}

/** The resources of `pack`, loading them the first time they are asked for. */
export function packResources(pack: Readonly<PackSource>): PackResources {
  let resources = loaded.get(keyOf(pack));
  resources?.retire(false);
  if (resources === undefined) {
    resources = new PackResources(pack, warnOnce);
    loaded.set(keyOf(pack), resources);
  }
  return resources;
}

/**
 * Waits until the resources of every pack in `packs` have loaded (an export's first frame needs
 * them). Resolves to what could not be loaded, for the user, and the files the store lacks.
 */
export async function preparePacks(
  packs: readonly Readonly<PackSource>[],
): Promise<{ problems: string[]; missing: string[] }> {
  const loaded = packs.map((pack) => ({ pack, resources: packResources(pack) }));
  await Promise.all(loaded.map(({ resources }) => resources.ready));
  return {
    problems: loaded.flatMap(({ resources }) => resources.problems),
    missing: loaded.flatMap(({ pack, resources }) =>
      resources.missing.map((file) => `${pack.manifest.id}: ${file}`),
    ),
  };
}
/**
 * Lets go of the resources of every pack not in `installed` (hashes) that no element draws from;
 * one still in use goes when its last element does.
 */
export function retainPackResources(installed: ReadonlySet<string>): void {
  for (const [sha256, resources] of [...loaded]) {
    if (!installed.has(sha256)) resources.retire(true);
  }
}
