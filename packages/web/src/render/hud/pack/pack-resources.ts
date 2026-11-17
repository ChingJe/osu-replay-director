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
import type { InstalledStylePack } from '@ord/core';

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

export class PackResources {
  readonly sha256: string;
  /** Settles when every image and font has loaded or failed. */
  readonly ready: Promise<void>;
  loaded = false;
  readonly images = new Map<string, LoadedImage>();
  /** By the font's id in the pack; a font that failed is missing. */
  readonly fonts = new Map<string, LoadedFont>();
  /** What could not be loaded, as sentences (a failed font draws in the theme's body font). */
  readonly problems: string[] = [];

  constructor(pack: Readonly<InstalledStylePack>, warn: (message: string) => void) {
    this.sha256 = pack.sha256;
    const report = (message: string): void => {
      this.problems.push(message);
      warn(message);
    };
    this.ready = this.#load(pack, report).finally(() => {
      this.loaded = true;
    });
  }

  async #load(pack: Readonly<InstalledStylePack>, warn: (message: string) => void): Promise<void> {
    const { manifest, sha256 } = pack;
    const url = (file: string): string => `ord://style/${sha256}/${file}`;
    const work: Promise<void>[] = [];
    for (const [id, asset] of Object.entries(manifest.assets ?? {})) {
      work.push(
        (async () => {
          try {
            const response = await fetch(url(asset.file));
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const bitmap = await createImageBitmap(await response.blob());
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
            const face = new FontFace(family, `url(${url(font.file)})`, {
              weight: String(font.weight ?? 400),
              style: font.style ?? 'normal',
            });
            await face.load();
            document.fonts.add(face);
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
}

const loaded = new Map<string, PackResources>();
const warned = new Set<string>();

function warnOnce(message: string): void {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(message);
}

/** The resources of `pack`, loading them the first time they are asked for. */
export function packResources(pack: Readonly<InstalledStylePack>): PackResources {
  let resources = loaded.get(pack.sha256);
  if (resources === undefined) {
    resources = new PackResources(pack, warnOnce);
    loaded.set(pack.sha256, resources);
  }
  return resources;
}

/**
 * Waits until the resources of every pack in `packs` have loaded (an export's first frame needs
 * them); resolves to what could not be loaded, for the user.
 */
export async function preparePacks(
  packs: readonly Readonly<InstalledStylePack>[],
): Promise<string[]> {
  const loaded = packs.map((pack) => packResources(pack));
  await Promise.all(loaded.map((resources) => resources.ready));
  return loaded.flatMap((resources) => resources.problems);
}
