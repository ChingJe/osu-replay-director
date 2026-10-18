/**
 * Skin loading and element lookup.
 *
 * Lookup rules implemented here:
 *
 * - Sources are tried in order: the selected skin, then the fallback skin
 *   (a built-in skin, which fills in whatever the selected skin lacks).
 *   Fallback is per element: an element is taken entirely from the first
 *   source that has it in any form.
 * - Within one source an image is looked up as `name@2x.png`, then
 *   `name.png`. A few non-gameplay backgrounds also accept `.jpg` (see
 *   {@link JPG_ELEMENTS}), tried after `.png` at the same resolution.
 * - Animations: within one source the frames `name-0`, `name-1`, ... are read
 *   until the first gap; when the source has no frame 0 its static `name` is
 *   used as a single frame; only then is the next source tried. So an
 *   animation beats the static image of the same skin, and any form in the
 *   selected skin beats every form in the fallback skin.
 * - `@2x` and normal files may be mixed inside one animation: every frame is
 *   resolved on its own (`@2x` first), and carries its own `scale`, so a
 *   frame exists when either resolution exists. This is what stable does.
 * - Names are matched case-insensitively through the manifest's lower-case
 *   keys.
 */

import { fileIndexKey } from '@ord/core';
import type { SkinManifest } from '@ord/core';
import { call } from '../library/ipc.ts';
import { lookupFile, skinFileUrl } from '../library/files.ts';
import type { SkinImage, SkinResolver } from './types.ts';

/** Sample extensions in lookup order. */
export const SAMPLE_EXTENSIONS: readonly string[] = ['.wav', '.ogg', '.mp3'];

/**
 * Elements stable also loads from a `.jpg`. Everything else must be a `.png`.
 */
const JPG_ELEMENTS: ReadonlySet<string> = new Set(['menu-background', 'playfield']);

function findImage(source: SkinManifest, name: string): SkinImage | null {
  const extensions = JPG_ELEMENTS.has(name) ? ['.png', '.jpg'] : ['.png'];
  for (const [suffix, scale] of [
    ['@2x', 2],
    ['', 1],
  ] as const) {
    for (const extension of extensions) {
      const path = lookupFile(source.files, `${name}${suffix}${extension}`);
      if (path !== null) return { url: skinFileUrl(source.id, path), scale };
    }
  }
  return null;
}

function findFrames(source: SkinManifest, name: string, separator: string): SkinImage[] {
  const frames: SkinImage[] = [];
  for (let index = 0; ; index++) {
    const frame = findImage(source, `${name}${separator}${index}`);
    if (frame === null) return frames;
    frames.push(frame);
  }
}

function findSample(source: SkinManifest, name: string): string | null {
  for (const extension of SAMPLE_EXTENSIONS) {
    const path = lookupFile(source.files, `${name}${extension}`);
    if (path !== null) return skinFileUrl(source.id, path);
  }
  return null;
}

/**
 * Builds the resolver for a selected skin and the fallback skin. Pass null,
 * or the selected manifest again, when the selected skin is the fallback.
 * Pure: no requests are made.
 */
export function createSkinResolver(
  selected: SkinManifest,
  fallback: SkinManifest | null,
): SkinResolver {
  const sources: SkinManifest[] =
    fallback === null || fallback === selected || fallback.id === selected.id
      ? [selected]
      : [selected, fallback];

  const images = new Map<string, SkinImage | null>();
  const animations = new Map<string, readonly SkinImage[]>();
  const samples = new Map<string, string | null>();

  return {
    ini: selected.ini,

    image(name) {
      const key = fileIndexKey(name);
      let result = images.get(key);
      if (result === undefined) {
        result = null;
        for (const source of sources) {
          result = findImage(source, key);
          if (result !== null) break;
        }
        images.set(key, result);
      }
      return result;
    },

    animation(name, separator = '-') {
      const key = fileIndexKey(name);
      const cacheKey = `${separator}|${key}`;
      let result = animations.get(cacheKey);
      if (result === undefined) {
        result = [];
        for (const source of sources) {
          const frames = findFrames(source, key, separator);
          if (frames.length > 0) {
            result = frames;
            break;
          }
          const still = findImage(source, key);
          if (still !== null) {
            result = [still];
            break;
          }
        }
        result = Object.freeze(result);
        animations.set(cacheKey, result);
      }
      return result;
    },

    fallbackImage(name) {
      return findImage(sources[sources.length - 1]!, fileIndexKey(name));
    },

    // Exact name only: animation frames are not considered, so an element the
    // selected skin has only as `name-0`, `name-1`, ... (or `sliderb0`) is
    // reported under those frame names, not under `name`.
    hasOwn(name) {
      return findImage(selected, fileIndexKey(name)) !== null;
    },

    sample(name) {
      const key = fileIndexKey(name);
      let result = samples.get(key);
      if (result === undefined) {
        result = null;
        for (const source of sources) {
          result = findSample(source, key);
          if (result !== null) break;
        }
        samples.set(key, result);
      }
      return result;
    },
  };
}

/**
 * Fetches the manifest of the selected skin and, when it is a different skin,
 * of the fallback skin, and returns the resolver over both.
 *
 * @param fallbackSkinId Id of the fallback skin; null when there is none.
 */
export async function loadSkin(
  skinId: string,
  fallbackSkinId: string | null,
): Promise<SkinResolver> {
  const manifest = (id: string) => call('library.skinManifest', { id });
  if (fallbackSkinId === null || fallbackSkinId === skinId) {
    return createSkinResolver(await manifest(skinId), null);
  }
  const [selected, fallback] = await Promise.all([manifest(skinId), manifest(fallbackSkinId)]);
  return createSkinResolver(selected, fallback);
}
