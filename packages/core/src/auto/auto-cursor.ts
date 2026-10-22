/**
 * How Auto's cursor moves and presses its keys: the options and their
 * normalisation. The styles themselves are played in `direct.ts` (`'lazer'`,
 * `'dancer'`) and `natural-run.ts` (`'natural'`), from `auto.ts`.
 */

import { NATURAL_TUNING_DEFAULTS, normalizeNaturalTuning } from './natural/tuning.ts';
import type { NaturalTuning } from './natural/tuning.ts';

/**
 * - `'lazer'`: a straight line between objects that starts fast and slows
 *   down on approach (lazer's Auto).
 * - `'dancer'`: a curve that leaves along the direction the cursor came from
 *   (a slider's direction at its end) and arrives heading for the object
 *   after.
 * - `'natural'`: modelled on measurements of top players' replays; see
 *   `natural/cursor.ts`.
 */
export type AutoCursorStyle = 'lazer' | 'dancer' | 'natural';

export const AUTO_CURSOR_STYLES: readonly AutoCursorStyle[] = ['lazer', 'dancer', 'natural'];

/**
 * How the `'natural'` style uses its two keys (the other styles always
 * alternate):
 *
 * - `'hybrid'`: as most players do: alternating on fast rhythms, mostly
 *   one key on slow ones, either in between.
 * - `'single'` (single tap): one key, unless the rhythm is too fast for it.
 * - `'alternate'`: the other key on every hit.
 */
export type AutoKeyStyle = 'hybrid' | 'single' | 'alternate';

export const AUTO_KEY_STYLES: readonly AutoKeyStyle[] = ['hybrid', 'single', 'alternate'];

/** Auto's cursor. `keys`, `seed` and `tuning` only matter for `'natural'`. */
export interface AutoCursorOptions {
  readonly style?: AutoCursorStyle;
  readonly keys?: AutoKeyStyle;
  /** Positive integer: the same seed gives the same motion, keys and timing. */
  readonly seed?: number;
  /** The natural cursor's trade-offs; fields left out keep their defaults (see `NaturalTuning`). */
  readonly tuning?: Partial<NaturalTuning>;
}

/** `AutoCursorOptions` with every field filled in. */
export interface NormalizedAutoCursor extends Required<Omit<AutoCursorOptions, 'tuning'>> {
  readonly tuning: NaturalTuning;
}

/**
 * Defaults of `normalizeAutoCursor`. The style defaults to `'lazer'` here;
 * an application may choose another default for its users.
 */
export const AUTO_CURSOR_DEFAULTS: NormalizedAutoCursor = {
  style: 'lazer',
  keys: 'hybrid',
  seed: 1,
  tuning: NATURAL_TUNING_DEFAULTS,
};

/** Largest seed; larger ones are clamped to it. */
const SEED_MAX = 2 ** 31 - 1;

/**
 * Fills in and clamps Auto cursor options: an unknown style or key style
 * gives the default, the seed is rounded and clamped to 1..2^31-1, and a
 * seed that is not a finite number gives the default, and the tuning is
 * filled in and clamped (see `normalizeNaturalTuning`). Unknown fields are
 * ignored.
 */
export function normalizeAutoCursor(value: unknown): NormalizedAutoCursor {
  const source = (typeof value === 'object' && value !== null ? value : {}) as Record<
    string,
    unknown
  >;
  const defaults = AUTO_CURSOR_DEFAULTS;
  const { style, keys, seed, tuning } = source;
  return {
    style: AUTO_CURSOR_STYLES.includes(style as AutoCursorStyle)
      ? (style as AutoCursorStyle)
      : defaults.style,
    keys: AUTO_KEY_STYLES.includes(keys as AutoKeyStyle) ? (keys as AutoKeyStyle) : defaults.keys,
    seed:
      typeof seed === 'number' && Number.isFinite(seed)
        ? Math.min(SEED_MAX, Math.max(1, Math.round(seed)))
        : defaults.seed,
    tuning: normalizeNaturalTuning(tuning),
  };
}
