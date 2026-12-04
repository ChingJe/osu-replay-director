/**
 * How Auto plays, as one value: its cursor, the natural cursor's preset and its mods. A project
 * made for an Auto play keeps one (it decides the play itself, like the file of a replay); the
 * settings keep the one a new project and the player outside the studio start from.
 */

import type { AppliedMod } from '../mods.ts';
import { NATURAL_TUNING_DEFAULTS } from './natural/tuning.ts';
import type { NaturalPresetId } from './natural/presets.ts';
import type { NormalizedAutoCursor } from './auto-cursor.ts';

export interface AutoPlay {
  /** Auto's cursor: the style, and the natural cursor's keys, seed and options. */
  readonly cursor: NormalizedAutoCursor;
  /** The preset the natural cursor's options started from (shown as changed when they differ). */
  readonly naturalPreset: NaturalPresetId;
  /**
   * The mods Auto plays with: only those Auto offers, without conflicts, in the canonical order,
   * a speed mod's custom speed as its `speed_change`. None by default.
   */
  readonly mods: readonly AppliedMod[];
}

/**
 * What the application starts Auto with: the natural cursor (core's own default cursor is
 * lazer's), the conservative preset and no mods.
 */
export const DEFAULT_AUTO_PLAY: AutoPlay = Object.freeze({
  cursor: Object.freeze({
    style: 'natural',
    keys: 'hybrid',
    seed: 1,
    tuning: NATURAL_TUNING_DEFAULTS,
  }),
  naturalPreset: 'conservative',
  mods: Object.freeze([]),
});
