/**
 * Skin loading and element lookup.
 *
 * Lookup rules implemented here:
 *
 * - Images are taken from up to three sources, in order: the skin elements in the folder of
 *   the beatmap being played (unless "Ignore beatmap skin" is on), the selected skin, then the
 *   fallback skin (a built-in skin, which fills in whatever the others lack). This is the order
 *   of osu! stable and osu!lazer, where the beatmap's skin comes before the user's skin for
 *   every image the gameplay draws, the HUD and the cursor included (lazer's `Player` puts
 *   all of them inside its `RulesetSkinProvidingContainer`, whose `BeatmapSkinProvidingContainer`
 *   serves the beatmap's skin first; Copyright (c) ppy Pty Ltd, MIT Licence).
 * - Fallback is per element: an element is taken entirely from the first source that has it in
 *   any form (lazer's `LegacySkinExtensions.GetTextures`).
 * - Within one source, files are found by the rules of `findSkinImageFile` and
 *   `findSkinAnimationFiles` (core): `@2x` before normal resolution in a skin, never `@2x` from
 *   a beatmap's folder; an animation (`name-0`, `name-1`, ... until the first gap) beats the
 *   still `name` of the same source, and any form in an earlier source beats every form in a
 *   later one.
 * - Only images come from the beatmap's folder. Its `skin.ini` is not read: osu!lazer reads a
 *   beatmap's skin settings from the `.osu` file (`LegacyBeatmapSkin`), whose only ones are its
 *   `[Colours]`, which "Ignore beatmap colours" governs. Its sounds are the hit sound module's,
 *   under "Ignore beatmap hitsounds" (`audio/hitsounds.ts`).
 * - Names are matched case-insensitively through the manifests' lower-case keys.
 */

import {
  BEATMAP_FOLDER_RULES,
  SKIN_FOLDER_RULES,
  fileIndexKey,
  findSkinAnimationFiles,
  findSkinImageFile,
  lookupFile,
} from '@ord/core';
import type { BeatmapSetManifest, FileIndex, SkinFileRules, SkinManifest } from '@ord/core';
import { call } from '../ipc.ts';
import { readableSkinId } from './absent-skins.ts';
import { beatmapSetFileUrl, skinFileUrl } from '../library/files.ts';
import { findStoryboardSample } from '../audio/storyboard-samples.ts';
import type { SkinImage, SkinImageSource, SkinResolver } from './types.ts';

/** Sample extensions in lookup order, as osu!lazer looks them up. */
export const SAMPLE_EXTENSIONS: readonly string[] = ['.wav', '.mp3', '.ogg'];

/** One place images are taken from. */
interface ImageSource {
  readonly kind: SkinImageSource;
  readonly files: FileIndex;
  readonly rules: SkinFileRules;
  url(path: string): string;
}

function skinSource(kind: 'skin' | 'fallback', manifest: SkinManifest): ImageSource {
  return {
    kind,
    files: manifest.files,
    rules: SKIN_FOLDER_RULES,
    url: (path) => skinFileUrl(manifest.id, path),
  };
}

function beatmapSource(manifest: BeatmapSetManifest): ImageSource {
  return {
    kind: 'beatmap',
    files: manifest.files,
    rules: BEATMAP_FOLDER_RULES,
    url: (path) => beatmapSetFileUrl(manifest.id, path),
  };
}

function findImage(source: ImageSource, name: string): SkinImage | null {
  const file = findSkinImageFile(source.files, name, source.rules);
  return file === null
    ? null
    : { url: source.url(file.path), scale: file.scale, source: source.kind };
}

function findAnimation(source: ImageSource, name: string, separator: '-' | ''): SkinImage[] {
  return findSkinAnimationFiles(source.files, name, separator, source.rules).map((file) => ({
    url: source.url(file.path),
    scale: file.scale,
    source: source.kind,
  }));
}

/** A picture a storyboard draws from a skin's or the beatmap folder's files: its URL, and 2 for an `@2x` file (drawn at half its pixel size). */
export interface StoryboardPictureFile {
  readonly url: string;
  readonly scale: 1 | 2;
}

/** `path` with `@2x` before its extension (`sb/a.png` → `sb/a@2x.png`), or at its end. */
function doubleSizeName(path: string): string {
  const slash = path.lastIndexOf('/');
  const dot = path.lastIndexOf('.');
  return dot > slash ? `${path.slice(0, dot)}@2x${path.slice(dot)}` : `${path}@2x`;
}

/**
 * The picture a storyboard that asks for the skin's pictures (`UseSkinSprites: 1`) draws for
 * `path`, looked up as osu!lazer looks it up in a skin: the skin elements of the beatmap's folder
 * (`beatmap`; null when the clip ignores the beatmap skin), then each of `skins` in turn (the
 * clip's skin, then the built-in one); in each the whole path, then its last segment, each first
 * in its `@2x` form. The exact file name only: unlike a skin element, no other extension is tried.
 * Null when none has it: the storyboard then draws the beatmap's own file, as any storyboard does.
 */
export function findStoryboardPicture(
  beatmap: BeatmapSetManifest | null,
  skins: readonly SkinManifest[],
  path: string,
): StoryboardPictureFile | null {
  const key = fileIndexKey(path);
  const last = key.slice(key.lastIndexOf('/') + 1);
  const names = last === key ? [key] : [key, last];
  const sources: { files: FileIndex; url: (actual: string) => string }[] = [
    ...(beatmap === null
      ? []
      : [{ files: beatmap.files, url: (actual: string) => beatmapSetFileUrl(beatmap.id, actual) }]),
    ...skins.map((skin) => ({
      files: skin.files,
      url: (actual: string) => skinFileUrl(skin.id, actual),
    })),
  ];
  for (const source of sources) {
    for (const name of names) {
      const double = lookupFile(source.files, doubleSizeName(name));
      if (double !== null) return { url: source.url(double), scale: 2 };
      const single = lookupFile(source.files, name);
      if (single !== null) return { url: source.url(single), scale: 1 };
    }
  }
  return null;
}

function findSample(source: SkinManifest, name: string): string | null {
  for (const extension of SAMPLE_EXTENSIONS) {
    const path = lookupFile(source.files, `${name}${extension}`);
    if (path !== null) return skinFileUrl(source.id, path);
  }
  return null;
}

/**
 * Builds the resolver for a selected skin and the fallback skin, with the skin elements of a
 * beatmap set's folder in front of both. Pass null, or the selected manifest again, for
 * `fallback` when the selected skin is the fallback; pass null for `beatmap` when the beatmap's
 * skin is ignored (or there is no beatmap). Pure: no requests are made.
 */
export function createSkinResolver(
  selected: SkinManifest,
  fallback: SkinManifest | null,
  beatmap: BeatmapSetManifest | null = null,
): SkinResolver {
  const skins: SkinManifest[] =
    fallback === null || fallback === selected || fallback.id === selected.id
      ? [selected]
      : [selected, fallback];
  const skinSources = skins.map((skin, index) =>
    skinSource(index === 0 ? 'skin' : 'fallback', skin),
  );
  const sources: ImageSource[] =
    beatmap === null ? skinSources : [beatmapSource(beatmap), ...skinSources];
  // The sources `fallbackImage` reads: the selected skin passed over.
  const passedOver: ImageSource[] =
    beatmap === null
      ? [skinSources[skinSources.length - 1]!]
      : [sources[0]!, skinSources[skinSources.length - 1]!];

  const images = new Map<string, SkinImage | null>();
  const animations = new Map<string, readonly SkinImage[]>();
  const samples = new Map<string, string | null>();

  const firstImage = (from: readonly ImageSource[], key: string): SkinImage | null => {
    for (const source of from) {
      const image = findImage(source, key);
      if (image !== null) return image;
    }
    return null;
  };

  return {
    ini: selected.ini,

    image(name) {
      const key = fileIndexKey(name);
      let result = images.get(key);
      if (result === undefined) {
        result = firstImage(sources, key);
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
          const frames = findAnimation(source, key, separator);
          if (frames.length > 0) {
            result = frames;
            break;
          }
        }
        result = Object.freeze(result);
        animations.set(cacheKey, result);
      }
      return result;
    },

    fallbackImage(name) {
      return firstImage(passedOver, fileIndexKey(name));
    },

    sample(name) {
      const key = fileIndexKey(name);
      let result = samples.get(key);
      if (result === undefined) {
        result = null;
        for (const skin of skins) {
          result = findSample(skin, key);
          if (result !== null) break;
        }
        samples.set(key, result);
      }
      return result;
    },

    storyboardSample(path) {
      for (const skin of skins) {
        const found = findStoryboardSample(skin.files, path);
        if (found !== null) return skinFileUrl(skin.id, found);
      }
      return null;
    },
  };
}

/**
 * The manifest of the selected skin (of the default one while the selected cannot be read) and,
 * when it is a different skin, of the fallback skin.
 */
export async function loadSkinManifests(
  skinId: string,
  fallbackSkinId: string | null,
): Promise<[SkinManifest, SkinManifest | null]> {
  const manifest = (id: string) => call('library.skinManifest', { id });
  const read = readableSkinId(skinId);
  if (fallbackSkinId === null || fallbackSkinId === read) return [await manifest(read), null];
  const [selected, fallback] = await Promise.all([manifest(read), manifest(fallbackSkinId)]);
  return [selected, fallback];
}
