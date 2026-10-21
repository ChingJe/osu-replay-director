/**
 * Ready-made tunings of the natural cursor (see `NaturalTuning`), named by
 * how they move, and what a settings screen needs around them: telling
 * whether a tuning is still a preset, and the anticipation as one setting.
 */

import {
  NATURAL_TUNING_DEFAULTS,
  NATURAL_TUNING_RANGES,
  NATURAL_TUNING_SCALARS,
} from './natural-tuning.ts';
import type { NaturalTuning, NaturalTuningScalar } from './natural-tuning.ts';

/**
 * The presets, named by how they move:
 *
 * - `'conservative'`: the defaults. Never more than 0.6 of the way to an
 *   object before it appears, never further from an object that is
 *   already near, no added arcs.
 * - `'players'`: closer to how players measure: further before an object
 *   appears, wandering from near objects and back, slight irregular arcs,
 *   wide departures, arriving slower than leaving.
 * - `'smooth'`: leaves hits turning with the flow, aims tightly, calm waits.
 * - `'snappy'`: follows sliders tightly, leaves fast, settles into hits,
 *   aims very tightly.
 * - `'loose'`: gives sliders a lot of slack, leaves fast, scatters more,
 *   busier waits.
 */
export type NaturalPresetId = 'conservative' | 'players' | 'smooth' | 'snappy' | 'loose';

export const NATURAL_PRESET_IDS: readonly NaturalPresetId[] = [
  'conservative',
  'players',
  'smooth',
  'snappy',
  'loose',
];

const preset = (fields: Partial<NaturalTuning>): NaturalTuning =>
  Object.freeze({ ...NATURAL_TUNING_DEFAULTS, ...fields });

const PLAYERS = preset({
  progressCap: 0.9,
  nearAway: 2,
  jumpArc: 1,
  departureSpread: 2,
  arriveSpeed: 0.8,
  departSpeed: 0.92,
});

export const NATURAL_PRESETS: Readonly<Record<NaturalPresetId, NaturalTuning>> = Object.freeze({
  conservative: NATURAL_TUNING_DEFAULTS,
  players: PLAYERS,
  smooth: preset({
    departureSpread: 1.4,
    followSlack: 0.95,
    scatter: 0.93,
    departSpeed: 0.95,
    waitActivity: 0.8,
  }),
  snappy: preset({
    departureSpread: 0.8,
    followSlack: 0.88,
    scatter: 0.85,
    departSpeed: 1.1,
    arriveSpeed: 0.85,
  }),
  loose: preset({ followSlack: 1.15, scatter: 1.15, departSpeed: 1.05, waitActivity: 1.3 }),
});

/** Relative difference below which two values of a field count as the same. */
const SAME = 1e-3;

/** Whether two tunings are the same (each field within a thousandth of its range). */
export function sameNaturalTuning(a: NaturalTuning, b: NaturalTuning): boolean {
  const close = (key: NaturalTuningScalar | 'kindBias', x: number, y: number): boolean => {
    const [lo, hi] = NATURAL_TUNING_RANGES[key];
    return Math.abs(x - y) <= SAME * (hi - lo);
  };
  return (
    NATURAL_TUNING_SCALARS.every((key) => close(key, a[key], b[key])) &&
    a.kindBias.every((value, k) => close('kindBias', value, b.kindBias[k]!))
  );
}

/**
 * Anticipation as one setting from 0 (the defaults: `progressCap` 0.6 and
 * no `nearAway`) to 1 (as the `'players'` preset: `progressCap` 0.9,
 * `nearAway` 2 radii), both fields moving together in a straight line.
 */
const ANTICIPATION_FROM = NATURAL_TUNING_DEFAULTS;
const ANTICIPATION_TO = PLAYERS;

/** Where `tuning` is on the anticipation setting (0 to 1; by `progressCap`). */
export function naturalAnticipation(tuning: NaturalTuning): number {
  const lo = ANTICIPATION_FROM.progressCap;
  const hi = ANTICIPATION_TO.progressCap;
  return Math.min(1, Math.max(0, (tuning.progressCap - lo) / (hi - lo)));
}

/** `tuning` with the anticipation setting at `amount` (0 to 1, clamped). */
export function withNaturalAnticipation(tuning: NaturalTuning, amount: number): NaturalTuning {
  const u = Number.isFinite(amount) ? Math.min(1, Math.max(0, amount)) : 0;
  const along = (key: 'progressCap' | 'nearAway'): number =>
    ANTICIPATION_FROM[key] + (ANTICIPATION_TO[key] - ANTICIPATION_FROM[key]) * u;
  return { ...tuning, progressCap: along('progressCap'), nearAway: along('nearAway') };
}
