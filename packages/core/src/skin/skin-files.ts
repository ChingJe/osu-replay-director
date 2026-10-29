/**
 * Which file of a folder serves a skin image: the lookup rules of one source of skin images (a
 * skin's folder, or a beatmap set's folder holding skin elements), as names in its file index.
 * Combining sources (which one wins) is the renderer's skin resolver.
 *
 * - An image is `name.png`; a few non-gameplay backgrounds also accept `name.jpg` (see
 *   {@link JPG_ELEMENTS}), tried after `.png` at the same resolution.
 * - A skin's folder may hold a high-resolution `name@2x.png`, tried first and drawn at half its
 *   pixel size. A beatmap's folder may not: its `@2x` files are never used, and its `name.png`
 *   is drawn at its own size. This is stable's rule, which osu!lazer follows
 *   (`LegacyBeatmapSkin.AllowHighResolutionSprites` is false; Copyright (c) ppy Pty Ltd, MIT
 *   Licence).
 * - An animation is the frames `name-0`, `name-1`, ... (`sliderb0`, ... for the slider ball),
 *   read until the first missing one; without a frame 0 it is the still `name` as one frame.
 *   Each frame is looked up on its own, so `@2x` and normal frames may be mixed.
 * - Names are matched as the file index keys them (`fileIndexKey`: case-insensitive, `/`
 *   separators).
 */

import { fileIndexKey } from '../file-names.ts';

/** A folder's file index (`FileIndex`): each file by its `fileIndexKey`. */
type Files = Readonly<Record<string, string>>;

/** Elements stable also loads from a `.jpg`. Everything else must be a `.png`. */
const JPG_ELEMENTS: ReadonlySet<string> = new Set(['menu-background', 'playfield']);

/** A file of a folder that serves a skin image. */
export interface SkinImageFile {
  /** The file's path in the folder, as its file index gives it. */
  readonly path: string;
  /** 2 for an `@2x` file: drawn at half its pixel size. */
  readonly scale: 1 | 2;
}

/** How a folder serves skin images. */
export interface SkinFileRules {
  /** Whether `@2x` files are used: true for a skin, false for a beatmap's folder. */
  readonly highResolution: boolean;
}

/** The rules of a skin's folder. */
export const SKIN_FOLDER_RULES: SkinFileRules = Object.freeze({ highResolution: true });
/** The rules of a beatmap set's folder. */
export const BEATMAP_FOLDER_RULES: SkinFileRules = Object.freeze({ highResolution: false });

function lookup(files: Files, name: string): string | null {
  // Own properties only: names such as "constructor" must not hit the prototype.
  return Object.hasOwn(files, name) ? (files[name] ?? null) : null;
}

/** The file serving the image `name` (without extension), or null when the folder has none. */
export function findSkinImageFile(
  files: Files,
  name: string,
  rules: SkinFileRules,
): SkinImageFile | null {
  const key = fileIndexKey(name);
  const extensions = JPG_ELEMENTS.has(key) ? ['.png', '.jpg'] : ['.png'];
  const resolutions = rules.highResolution
    ? ([
        ['@2x', 2],
        ['', 1],
      ] as const)
    : ([['', 1]] as const);
  for (const [suffix, scale] of resolutions) {
    for (const extension of extensions) {
      const path = lookup(files, `${key}${suffix}${extension}`);
      if (path !== null) return { path, scale };
    }
  }
  return null;
}

/**
 * The files of the animation `name`: its frames `name{separator}0`, ... until the first missing
 * one, else its still image as one frame; empty when the folder has neither.
 */
export function findSkinAnimationFiles(
  files: Files,
  name: string,
  separator: '-' | '',
  rules: SkinFileRules,
): SkinImageFile[] {
  const frames: SkinImageFile[] = [];
  for (let index = 0; ; index++) {
    const frame = findSkinImageFile(files, `${name}${separator}${index}`, rules);
    if (frame === null) break;
    frames.push(frame);
  }
  if (frames.length > 0) return frames;
  const still = findSkinImageFile(files, name, rules);
  return still === null ? [] : [still];
}
