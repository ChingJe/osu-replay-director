/**
 * Stable's health bar, following its documented behaviour and confirmed
 * against the health graphs of stable's replays.
 *
 * Health runs from 0 to `MAX_HEALTH` and starts full. Every judgement
 * changes it: hits gain (scaled by a per-beatmap multiplier), misses lose
 * (by an amount that grows with HP), and the last object of a combo gains
 * extra when hit (more when the combo had only 300s, less with 100s, least
 * with 50s or misses). Between judgements health drains at a per-beatmap
 * rate during play, a quarter as fast while a spinner is going on, and
 * slower under HT.
 *
 * The drain rate and the multipliers come from simulating a play that hits
 * everything: the rate starts high and is lowered (and the gains raised)
 * until such a play never gets close to failing. The structure of that
 * search is ported from osu!lazer's `LegacyDrainingHealthProcessor`
 * (Copyright (c) ppy Pty Ltd, MIT Licence), on stable's health scale and
 * with stable's two gain multipliers; the gains, the drain periods and the
 * multiplier adjustments follow the documented behaviour of stable too.
 */

import type { HitObject, ProcessedBeatmap } from '../../objects/types.ts';
import { difficultyRange } from '../../beatmap/difficulty.ts';
import type { BaseResult } from '../results.ts';

/** Full health. */
export const MAX_HEALTH = 200;

/** What a judgement is, as far as health is concerned. */
export type HealthResult =
  | { readonly kind: 'object'; readonly result: BaseResult }
  /** A slider's head, repeat or tail (`hit` or missed). */
  | { readonly kind: 'sliderEdge'; readonly hit: boolean }
  | { readonly kind: 'sliderTick'; readonly hit: boolean }
  /** A spinner's counted half rotation (from the second on), or a bonus one. */
  | { readonly kind: 'spin'; readonly bonus: boolean }
  /**
   * The extra gain of a hit on the last object of a combo: `perfect` when
   * the combo had only 300s, `good` when it had no 50 or miss.
   */
  | { readonly kind: 'comboEnd'; readonly grade: 'perfect' | 'good' | 'other' };

const GAIN_300 = 6;
const GAIN_100 = 2.2;
const GAIN_50 = 0.4;
const GAIN_SLIDER_EDGE = 4;
const GAIN_SLIDER_TICK = 3;
const GAIN_SPIN = 1.7;
const GAIN_BONUS_SPIN = 2;
const COMBO_END_GAINS = { perfect: 14, good: 10, other: 6 } as const;

/** The gain multipliers of a beatmap. */
export interface HealthMultipliers {
  /** Of every gain but the combo ends. */
  readonly normal: number;
  /** Of the combo ends' gains. */
  readonly comboEnd: number;
}

/** The health change of a judgement on a beatmap of drain rate `hp`. */
export function healthChange(
  result: HealthResult,
  hp: number,
  multipliers: HealthMultipliers,
): number {
  const { normal } = multipliers;
  switch (result.kind) {
    case 'object':
      switch (result.result) {
        case 300:
          return normal * GAIN_300;
        case 100:
          return normal * difficultyRange(hp, 8 * GAIN_100, GAIN_100, GAIN_100);
        case 50:
          return normal * difficultyRange(hp, 8 * GAIN_50, GAIN_50, GAIN_50);
        case 0:
          return difficultyRange(hp, -6, -25, -40);
      }
      break;
    case 'sliderEdge':
    case 'sliderTick':
      if (!result.hit) return difficultyRange(hp, -4, -15, -28);
      return normal * (result.kind === 'sliderEdge' ? GAIN_SLIDER_EDGE : GAIN_SLIDER_TICK);
    case 'spin':
      return normal * (result.bonus ? GAIN_BONUS_SPIN : GAIN_SPIN);
    case 'comboEnd':
      return multipliers.comboEnd * COMBO_END_GAINS[result.grade];
  }
}

/** A stretch of time in which health drains, at `scale` times the drain rate. */
export interface DrainSegment {
  readonly start: number;
  readonly end: number;
  readonly scale: number;
}

/** Health drains this much slower (as a factor) while a spinner is going on. */
const SPINNER_DRAIN_SCALE = 0.25;
/** Health drains this much slower (as a factor) under HT. */
const HALF_TIME_DRAIN_SCALE = 0.75;

/**
 * Formats before this version drain until a break begins rather than until
 * the last object before it ends.
 */
const BREAK_DRAIN_CHANGE = 8;

/** The parameters of a beatmap's health. */
export interface DrainParameters {
  /** Health lost per millisecond of drain. */
  readonly drainRate: number;
  readonly multipliers: HealthMultipliers;
}

/** Where the drain rate search starts: a full bar in 4 seconds. */
const INITIAL_DRAIN_RATE = 0.05;
/** The rate is lowered by this factor when the simulated play gets too low. */
const LOWER_RATE = 0.96;
/** ...and by this one when it ends too low. */
const LOWER_RATE_AT_END = 0.94;
/** When the simulated play ends too low or recovers too little, the gains grow by this factor. */
const RAISE_NORMAL_GAINS = 1.01;
/** ...and the combo ends' gains by this one. */
const RAISE_COMBO_END_GAINS = 1.01;

/**
 * The gain, in units of the normal multiplier, of the hits inside one
 * object of a play that hits everything: a slider's head, ticks, repeats
 * and tail, a spinner's counted half rotations from the second on up to
 * its requirement (bonus rotations are left out).
 */
function innerGain(object: HitObject, spinnerHalfSpins: (spinner: HitObject) => number): number {
  switch (object.kind) {
    case 'slider': {
      let gain = 0;
      for (const event of object.events) {
        gain += event.kind === 'tick' ? GAIN_SLIDER_TICK : GAIN_SLIDER_EDGE;
      }
      return gain;
    }
    case 'spinner':
      return Math.max(0, spinnerHalfSpins(object) - 1) * GAIN_SPIN;
    case 'circle':
      return 0;
  }
}

/** How a simulated play that hits everything went. */
type Simulation =
  /** It got too low at some point. */
  | { readonly tooLow: true }
  | {
      readonly tooLow: false;
      /** Health at the end. */
      readonly health: number;
      /** Health at the end had it never been capped at full. */
      readonly uncapped: number;
    };

/**
 * Plays every object of the beatmap as a 300 (and every hit inside it) at
 * `drainRate`, stopping as soon as health falls to `lowest`: either before
 * an object, or when the drain over a long object's own length, taken all
 * at once, would bring it there despite the hits inside.
 */
function simulateAllHits(
  objects: readonly HitObject[],
  segments: readonly DrainSegment[],
  drainRate: number,
  normal: number,
  innerGains: readonly number[],
  lowest: number,
): Simulation {
  let health = MAX_HEALTH;
  let uncapped = MAX_HEALTH;
  const lose = (amount: number) => {
    health = Math.max(0, health - amount);
    uncapped = Math.max(0, uncapped - amount);
  };
  const gain = (amount: number) => {
    health = Math.min(MAX_HEALTH, health + amount);
    uncapped += amount;
  };
  let lastTime = Number.NEGATIVE_INFINITY;
  for (const [index, object] of objects.entries()) {
    lose(drainRate * drainBetween(segments, lastTime, object.time));
    lastTime = object.endTime;
    if (health <= lowest) return { tooLow: true };
    const during = drainRate * drainBetween(segments, object.time, object.endTime);
    const overkill = Math.max(0, during - health);
    lose(during);
    gain(innerGains[index]! * normal);
    if (overkill > 0 && health - overkill <= lowest) return { tooLow: true };
    gain(GAIN_300 * normal);
  }
  return { tooLow: false, health, uncapped };
}

/**
 * The drain rate and gain multipliers of a beatmap, at its HP as HR or EZ
 * leave it (HT only scales the drain, see `drainSegments`). Starting from
 * `INITIAL_DRAIN_RATE` and multipliers of 1, a play that hits everything is
 * simulated over and over:
 *
 * - When health gets as low as `DifficultyRange(HP, 0.975, 0.8, 0.3)` of
 *   full, the rate is lowered by `LOWER_RATE`.
 * - When it ends below `DifficultyRange(HP, 0.99, 0.9, 0.4)` of full, the
 *   rate is lowered by `LOWER_RATE_AT_END` and the gains are raised.
 * - When the average gain per object (uncapped, less the drain) is below
 *   `DifficultyRange(HP, 0.04, 0.02, 0)` of full, the rate is lowered by
 *   `LOWER_RATE` and the gains are raised.
 *
 * The first rate that passes all three is the beatmap's. The simulated
 * play gains nothing at combo ends: with those gains, dense beatmaps keep
 * the starting rate, which fails replays that stable let pass.
 * `spinnerHalfSpins` gives the half rotations a spinner needs.
 */
export function computeDrain(
  beatmap: ProcessedBeatmap,
  spinnerHalfSpins: (spinner: HitObject) => number,
): DrainParameters {
  const objects = beatmap.hitObjects;
  const hp = beatmap.difficulty.hpDrainRate;
  let drainRate = INITIAL_DRAIN_RATE;
  let normal = 1;
  let comboEnd = 1;
  if (objects.length === 0) return { drainRate, multipliers: { normal, comboEnd } };

  const segments = drainSegments(beatmap, false, false);
  const innerGains = objects.map((object) => innerGain(object, spinnerHalfSpins));
  const lowest = MAX_HEALTH * difficultyRange(hp, 0.975, 0.8, 0.3);
  const lowestAtEnd = MAX_HEALTH * difficultyRange(hp, 0.99, 0.9, 0.4);
  const recoveryWanted = MAX_HEALTH * difficultyRange(hp, 0.04, 0.02, 0);
  for (;;) {
    const play = simulateAllHits(objects, segments, drainRate, normal, innerGains, lowest);
    if (play.tooLow) {
      drainRate *= LOWER_RATE;
      continue;
    }
    if (play.health < lowestAtEnd) {
      drainRate *= LOWER_RATE_AT_END;
    } else if ((play.uncapped - MAX_HEALTH) / objects.length < recoveryWanted) {
      drainRate *= LOWER_RATE;
    } else {
      return { drainRate, multipliers: { normal, comboEnd } };
    }
    normal *= RAISE_NORMAL_GAINS;
    comboEnd *= RAISE_COMBO_END_GAINS;
    if (!Number.isFinite(normal)) {
      // The search can only diverge on degenerate beatmaps: no drain at all.
      return { drainRate: 0, multipliers: { normal: 1, comboEnd: 1 } };
    }
  }
}

/**
 * The stretches of a beatmap in which health drains: from the first
 * object's start less its preempt to the last object's end, except
 * around breaks: from the end of the last object before a break to the
 * start of the first one after it (formats before v8: from the start of
 * the break, or that end if it is later). While a spinner goes on, health
 * drains a quarter as fast (`oldSpinners`: builds before 2019-05-10, at
 * the full rate), and `halfTime` scales everything by 0.75. Adjacent
 * stretches at the same scale are merged.
 */
export function drainSegments(
  beatmap: ProcessedBeatmap,
  halfTime: boolean,
  oldSpinners: boolean,
): DrainSegment[] {
  const objects = beatmap.hitObjects;
  if (objects.length === 0) return [];
  const first = objects[0]!.time - beatmap.difficulty.preempt;
  let last = Number.NEGATIVE_INFINITY;
  for (const object of objects) last = Math.max(last, object.endTime);

  const gaps = breakGaps(beatmap);
  const spinners = oldSpinners
    ? []
    : objects.filter((object) => object.kind === 'spinner' && object.endTime > object.time);
  const bounds = new Set([first, last]);
  for (const range of [...gaps, ...spinners.map((s) => ({ start: s.time, end: s.endTime }))]) {
    if (range.start > first && range.start < last) bounds.add(range.start);
    if (range.end > first && range.end < last) bounds.add(range.end);
  }
  const sorted = [...bounds].sort((a, b) => a - b);
  const baseScale = halfTime ? HALF_TIME_DRAIN_SCALE : 1;
  const segments: DrainSegment[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const start = sorted[i - 1]!;
    const end = sorted[i]!;
    const middle = (start + end) / 2;
    if (gaps.some((gap) => gap.start < middle && middle < gap.end)) continue;
    const inSpinner = spinners.some((s) => s.time < middle && middle < s.endTime);
    const scale = baseScale * (inSpinner ? SPINNER_DRAIN_SCALE : 1);
    const previous = segments.at(-1);
    if (previous && previous.end === start && previous.scale === scale) {
      segments[segments.length - 1] = { start: previous.start, end, scale };
    } else {
      segments.push({ start, end, scale });
    }
  }
  return segments;
}

/** The stretches around breaks in which health does not drain (see `drainSegments`). */
function breakGaps(beatmap: ProcessedBeatmap): { start: number; end: number }[] {
  const objects = beatmap.hitObjects;
  const gaps: { start: number; end: number }[] = [];
  for (const period of beatmap.breaks) {
    let before = Number.NEGATIVE_INFINITY;
    let after: number | null = null;
    for (const object of objects) {
      if (object.time <= period.startTime) before = Math.max(before, object.endTime);
      else if (object.time >= period.endTime) {
        after = object.time;
        break;
      }
    }
    if (after === null || before === Number.NEGATIVE_INFINITY) continue;
    const start =
      beatmap.formatVersion >= BREAK_DRAIN_CHANGE ? before : Math.max(before, period.startTime);
    if (after > start) gaps.push({ start, end: after });
  }
  return gaps;
}

/** The drain (in units of the drain rate) between `from` and `to`. */
export function drainBetween(segments: readonly DrainSegment[], from: number, to: number): number {
  let total = 0;
  for (const segment of segments) {
    if (segment.start >= to) break;
    const overlap = Math.min(to, segment.end) - Math.max(from, segment.start);
    if (overlap > 0) total += overlap * segment.scale;
  }
  return total;
}
