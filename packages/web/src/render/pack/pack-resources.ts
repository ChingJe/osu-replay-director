/**
 * The pictures and fonts of one style pack, installed or built in, loaded once per window from its
 * folder (`filesOf`): its images become textures, its fonts are added to the page under
 * names of their own (the pack's hash and its family), so that no pack's font can replace
 * another's or a shipped one. An element draws nothing until `ready`, so the first frame has the
 * fonts the text is measured with (a pack cannot use system fonts).
 *
 * A font that fails to load is not an error of the pack: its text falls back to the body font of
 * the theme, with a warning, and every machine that fails the same way draws the same.
 */

import type { Texture } from 'pixi.js';
import { builtinStyleFolder } from '@ord/core';
import type { StylePackManifest } from '@ord/core';
import { loadCharacterImage, loadPackImage } from './pack-images.ts';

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
 * A pack to draw: its manifest, and the SHA-256 of the archive its images and fonts come from;
 * null for the application's own packs, whose files come with it.
 */
export interface PackSource {
  readonly manifest: StylePackManifest;
  readonly sha256: string | null;
}

/** What the resources of a pack are kept under: the hash of its archive, or its id when built in. */
export const packKey = (pack: Readonly<PackSource>): string => pack.sha256 ?? pack.manifest.id;

/** The URL of the folder that holds the files of a pack. */
const filesOf = ({ manifest, sha256 }: Readonly<PackSource>): string =>
  sha256 === null
    ? `ord://builtin/styles/${builtinStyleFolder(manifest.id)}`
    : `ord://style/${sha256}`;

/** How many pictures of a pack are decoded at once: each is whole in memory until it is trimmed. */
const DECODED_AT_ONCE = 4;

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
  /** The elements drawing from these resources. */
  #users = 0;
  #disposed = false;
  readonly #faces: FontFace[] = [];
  readonly #bitmaps: ImageBitmap[] = [];

  constructor(pack: Readonly<PackSource>, warn: (message: string) => void) {
    this.key = packKey(pack);
    const report = (message: string): void => {
      this.problems.push(message);
      warn(message);
    };
    this.ready = this.#load(pack, report).finally(() => {
      this.loaded = true;
    });
  }

  async #load(pack: Readonly<PackSource>, warn: (message: string) => void): Promise<void> {
    const { manifest } = pack;
    const url = (file: string): string => `${filesOf(pack)}/${file}`;
    const images = Object.entries(manifest.assets ?? {});
    const work = Array.from({ length: DECODED_AT_ONCE }, async () => {
      for (let next = images.shift(); next !== undefined; next = images.shift()) {
        const [id, asset] = next;
        try {
          const response = await fetch(url(asset.file));
          if (response.status === 404) this.missing.push(asset.file);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const slice = asset.slice ?? null;
          // The cuts of a picture drawn in nine parts are measured from its own edges.
          const load =
            manifest.type === 'character' && slice === null ? loadCharacterImage : loadPackImage;
          const { texture, bitmap } = await load(await response.blob());
          this.#bitmaps.push(bitmap);
          this.images.set(id, { texture, slice });
        } catch (error) {
          warn(
            `The image ${id} of the style pack ${manifest.id} could not be loaded: ${String(error)}`,
          );
        }
      }
    });
    for (const [id, font] of Object.entries(manifest.fonts ?? {})) {
      work.push(
        (async () => {
          const family = `ord-${packKey(pack).slice(0, 12)}-${font.family}`;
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
  }

  /** An element starts drawing from the resources. */
  acquire(): void {
    this.#users++;
  }

  /** An element stops. */
  release(): void {
    this.#users--;
    this.letGo();
  }

  /**
   * Frees the resources in a while, unless an element draws from them then or the pack is kept:
   * elements are often made again at once, and would be blank until everything had loaded again.
   */
  letGo(): void {
    if (this.#unwanted()) setTimeout(() => void this.#freeUnwanted(), IDLE_MS);
  }

  #unwanted(): boolean {
    return this.#users <= 0 && !kept.has(this.key);
  }

  async #freeUnwanted(): Promise<void> {
    await this.ready;
    if (this.#unwanted()) this.dispose();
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
/** The packs (`packKey`) whose resources stay while nothing draws from them. */
let kept: ReadonlySet<string> = new Set();
/** How long the resources of any other pack stay after the last element. */
const IDLE_MS = 10_000;
const warned = new Set<string>();

function warnOnce(message: string): void {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(message);
}

/** The resources of `pack`, loading them the first time they are asked for. */
export function packResources(pack: Readonly<PackSource>): PackResources {
  let resources = loaded.get(packKey(pack));
  if (resources === undefined) {
    resources = new PackResources(pack, warnOnce);
    loaded.set(packKey(pack), resources);
  }
  return resources;
}

/** What a frame drawn from some packs has to wait for (`preparePacks`). */
export interface PreparedPacks {
  /** What could not be loaded, for the user. */
  readonly problems: string[];
  /** What to tell when files of a pack are not there, so that it would be drawn wrongly. */
  readonly missing: string | null;
  /** Call once the elements that draw from the packs are made, or not wanted any more. */
  release(): void;
}

/** Loads the resources of every pack in `packs` and keeps them until they are released. */
export async function preparePacks(packs: readonly Readonly<PackSource>[]): Promise<PreparedPacks> {
  const held = packs.map((pack) => ({ pack, resources: packResources(pack) }));
  for (const { resources } of held) resources.acquire();
  await Promise.all(held.map(({ resources }) => resources.ready));
  const lacking = held.filter(({ resources }) => resources.missing.length > 0);
  const files = lacking.flatMap(({ pack, resources }) =>
    resources.missing.map((file) => `${pack.manifest.id}: ${file}`),
  );
  const again = lacking.every(({ pack }) => pack.sha256 === null) ? 'application' : 'pack';
  return {
    problems: held.flatMap(({ resources }) => resources.problems),
    missing:
      files.length === 0
        ? null
        : `The files of a style are no longer kept (${files.join(', ')}). Install the ${again} again.`,
    release: () => {
      for (const { resources } of held.splice(0)) resources.release();
    },
  };
}

/** Names the packs (`packKey`) whose resources stay while nothing draws from them. */
export function retainPackResources(keep: ReadonlySet<string>): void {
  kept = keep;
  for (const resources of loaded.values()) resources.letGo();
}
