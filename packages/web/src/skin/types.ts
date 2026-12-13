import type { SkinIni } from '@ord/core';

/**
 * Where a skin image comes from: the skin elements in the folder of the beatmap being played,
 * the selected skin, or the fallback (built-in) skin.
 */
export type SkinImageSource = 'beatmap' | 'skin' | 'fallback';

/** One skin image. `scale` is 2 for an `@2x` file: display at half its pixel size. */
export interface SkinImage {
  readonly url: string;
  readonly scale: 1 | 2;
  readonly source: SkinImageSource;
}

/**
 * Resolves skin elements: the beatmap's skin elements (when they are used), then the selected
 * skin, then a built-in fallback skin (see `skin/index.ts` for the rules). Names are given
 * without extension, lower-case, with `/` separators, e.g. `hitcircle`, `num/berlin-0`.
 */
export interface SkinResolver {
  /** `skin.ini` of the selected skin (never the fallback's; a beatmap's folder has none). */
  readonly ini: SkinIni;
  /** The image for an element, or null when no source has it. */
  image(name: string): SkinImage | null;
  /**
   * The image for an element with the selected skin passed over: the beatmap's, else the
   * fallback skin's (the selected skin's when it has no fallback); null when neither has it.
   */
  fallbackImage(name: string): SkinImage | null;
  /**
   * Animation frames `name{separator}0`, `name{separator}1`, ... stopping at
   * the first missing frame. Falls back to the static image as one frame.
   * Empty when nothing exists. All frames come from the same source.
   * `separator` defaults to `-`; the slider ball uses `''` (`sliderb0`).
   */
  animation(name: string, separator?: '-' | ''): readonly SkinImage[];
  /**
   * URL of a skin sample by name without extension (`.wav`, `.ogg`, `.mp3` tried), from the
   * selected skin or the fallback skin, or null.
   */
  sample(name: string): string | null;
  /**
   * URL of the file a storyboard's sample `path` plays from the selected skin or the fallback skin
   * (each tried with every name of `storyboardSampleNames`), or null.
   */
  storyboardSample(path: string): string | null;
}
