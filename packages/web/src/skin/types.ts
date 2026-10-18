import type { SkinIni } from '@ord/core';

/** One skin image. `scale` is 2 for an `@2x` file: display at half its pixel size. */
export interface SkinImage {
  readonly url: string;
  readonly scale: 1 | 2;
}

/**
 * Resolves skin elements for the selected skin with fallback to a built-in
 * skin (`@2x` before normal resolution, selected skin before fallback).
 * Names are given without extension, lower-case, with `/` separators,
 * e.g. `hitcircle`, `num/berlin-0`.
 */
export interface SkinResolver {
  /** `skin.ini` of the selected skin (never the fallback's). */
  readonly ini: SkinIni;
  /** The image for an element, or null when no skin has it. */
  image(name: string): SkinImage | null;
  /**
   * The image for an element in the fallback skin only (the selected skin
   * when it has no fallback), or null when that skin lacks it.
   */
  fallbackImage(name: string): SkinImage | null;
  /**
   * Animation frames `name{separator}0`, `name{separator}1`, ... stopping at
   * the first missing frame. Falls back to the static image as one frame.
   * Empty when nothing exists. All frames come from the same skin.
   * `separator` defaults to `-`; the slider ball uses `''` (`sliderb0`).
   */
  animation(name: string, separator?: '-' | ''): readonly SkinImage[];
  /** True when the selected skin itself (not the fallback) has this element in any resolution. */
  hasOwn(name: string): boolean;
  /** URL of a sample by name without extension (`.wav`, `.ogg`, `.mp3` tried), or null. */
  sample(name: string): string | null;
}
