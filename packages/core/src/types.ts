/** Shared primitive types used across beatmap, skin, rules and replay data. */

/** Which game client's rules: osu! stable's or osu!lazer's. */
export type RulesClient = 'stable' | 'lazer';

export interface Vec2 {
  x: number;
  y: number;
}

/**
 * Identifies one independent click source (a key or a mouse button). Any
 * distinct values work, e.g. `'key1'`, `'key2'`, `'mouseLeft'`.
 */
export type InputSource = string | number;

/** 8-bit RGB colour (0-255 per channel). */
export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/**
 * Sample set ids as they appear in `.osu` files (timing points, hit samples).
 * `None` means "not specified here, inherit from the next level".
 */
export const SampleSet = {
  None: 0,
  Normal: 1,
  Soft: 2,
  Drum: 3,
} as const;
export type SampleSet = (typeof SampleSet)[keyof typeof SampleSet];
