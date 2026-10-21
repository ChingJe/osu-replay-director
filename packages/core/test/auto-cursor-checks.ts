/** Checks and fixtures shared by the Auto cursor tests. */

import { expect } from 'vitest';
import {
  NATURAL_TUNING_DEFAULTS,
  NATURAL_TUNING_RANGES,
  normalizeNaturalTuning,
} from '../src/auto/natural-tuning.ts';
import type { NaturalTuning } from '../src/auto/natural-tuning.ts';
import { LONGEST_REPORT_PERIOD } from '../src/auto/natural/style.ts';
import type { AutoCursorOptions } from '../src/auto/auto-cursor.ts';
import { playInputs } from '../src/game/playback.ts';
import { createGame } from '../src/game/game.ts';
import type { CursorMoveInput, GameEvent, GameInput } from '../src/game/types.ts';
import type { ProcessedBeatmap } from '../src/objects/types.ts';
import { makeMap, ofType } from './game-helpers.ts';
import { beforeAppearing, measureAuto, outsidePlayfield } from './auto-measure.ts';

const CLICK_LIMIT = 0.85 + 1e-9;
export const FOLLOW_LIMIT = 2.1;
/** How far (osu! px) the natural cursor may leave the playfield. */
export const PLAYFIELD_MARGIN = 64;
/**
 * Before an object appears, the natural cursor gets at most this share of
 * the way towards it (from where the object before left it, for objects 2
 * radii or more away): its cap and the tremor. Players: see
 * `NATURAL_TUNING_PLAYERS.progressCap`.
 */
export const PROGRESS_BEFORE_APPEARING = NATURAL_TUNING_DEFAULTS.progressCap + 0.05;

export function moves(inputs: readonly GameInput[]): CursorMoveInput[] {
  return inputs.filter((input): input is CursorMoveInput => input.type === 'move');
}

/** The cursor at each press, in order: [time, x, y]. */
export function pressPositions(inputs: readonly GameInput[]): [number, number, number][] {
  let cursor = { x: 256, y: 192 };
  const result: [number, number, number][] = [];
  for (const input of inputs) {
    if (input.type === 'move') cursor = { x: input.x, y: input.y };
    if (input.type === 'press') result.push([input.time, cursor.x, cursor.y]);
  }
  return result;
}

/** The last move at or before `time`. */
export function cursorAt(list: readonly CursorMoveInput[], time: number): CursorMoveInput {
  let found = list[0]!;
  for (const move of list) {
    if (move.time > time) break;
    found = move;
  }
  return found;
}

export function expectPerfect(
  beatmap: ProcessedBeatmap,
  inputs: readonly GameInput[],
  options = {},
  maxCombo = beatmap.maxCombo,
): GameEvent[] {
  const game = createGame(beatmap, options);
  const events = playInputs(game, inputs);
  expect(game.finished).toBe(true);
  expect(game.counts).toEqual({
    count300: beatmap.hitObjects.length,
    count100: 0,
    count50: 0,
    countMiss: 0,
  });
  expect(game.maxCombo).toBe(maxCombo);
  expect(ofType(events, 'comboBreak')).toEqual([]);
  expect(ofType(events, 'shake')).toEqual([]);
  expect(ofType(events, 'sliderPoint').every((event) => event.hit)).toBe(true);
  return events;
}

/**
 * The bounds of the styles: within 0.85 radii at every click; within 2.1 radii
 * of the ball wherever the game checks, up to the last scoring point for
 * `'natural'` (which leaves after it) and up to the end for the others.
 * `'natural'` also stays near the playfield and gets only part of the way
 * to objects before they appear.
 */
export function expectWithinBounds(
  beatmap: ProcessedBeatmap,
  inputs: readonly GameInput[],
  cursor: AutoCursorOptions,
): ReturnType<typeof measureAuto> {
  const measured = measureAuto(beatmap, inputs);
  expect(measured.click).toBeLessThanOrEqual(CLICK_LIMIT);
  expect(measured.followToLast).toBeLessThanOrEqual(FOLLOW_LIMIT);
  if (cursor.style !== 'natural') {
    expect(measured.follow).toBeLessThanOrEqual(FOLLOW_LIMIT);
  } else {
    expect(outsidePlayfield(beatmap, inputs)).toBeLessThanOrEqual(PLAYFIELD_MARGIN);
    // Its cap, and the tremor.
    const cap = normalizeNaturalTuning(cursor.tuning).progressCap;
    expect(beforeAppearing(beatmap, inputs).maxProgress).toBeLessThanOrEqual(
      PROGRESS_BEFORE_APPEARING - NATURAL_TUNING_DEFAULTS.progressCap + cap,
    );
  }
  return measured;
}

/**
 * Whether two consecutive moves in [from, to], more than a pen's longest
 * time between reports apart (beatmap ms at `rate`), are at the same spot.
 * (Frames closer than that may show the same report of a tablet, as
 * players' replays do.)
 */
export function standsStill(
  list: readonly CursorMoveInput[],
  from: number,
  to: number,
  rate = 1,
): boolean {
  let previous: CursorMoveInput | null = null;
  for (const move of list) {
    if (move.time < from) continue;
    if (move.time > to) break;
    if (
      previous &&
      move.time - previous.time > LONGEST_REPORT_PERIOD * rate &&
      move.x === previous.x &&
      move.y === previous.y
    ) {
      return true;
    }
    previous = move;
  }
  return false;
}

// Circles, a stack, a stream, sliders with ticks and repeats, a short
// slider and spinners.
export const SYNTHETIC = (() => {
  const hitObjects: string[] = [];
  let time = 1000;
  for (let i = 0; i < 6; i++) {
    hitObjects.push(`${60 + i * 60},${100 + (i % 3) * 80},${time},1,0`);
    time += 300;
    hitObjects.push(`100,${60 + i * 40},${time},2,0,L|450:${60 + i * 40},${1 + (i % 3)},350`);
    time += 1250 * (1 + (i % 3)) + 300;
    hitObjects.push(`300,300,${time},2,0,L|328:300,1,28`);
    time += 300;
    // A stack of three, then a stream of eight 100 ms apart.
    for (let k = 0; k < 3; k++) hitObjects.push(`200,200,${time + k * 250},1,0`);
    time += 750;
    for (let k = 0; k < 8; k++) {
      hitObjects.push(`${120 + 40 * k},${200 + 30 * Math.sin(k)},${time + k * 100},1,0`);
    }
    time += 1000;
    hitObjects.push(`256,192,${time},12,0,${time + 1200}`);
    time += 1600;
  }
  return { beatmap: makeMap({ hp: 3, hitObjects }), count: hitObjects.length };
})();

/** The styles, and the natural one with each key style and a few seeds. */
export const STYLES: AutoCursorOptions[] = [
  { style: 'lazer' },
  { style: 'dancer' },
  { style: 'natural' },
  { style: 'natural', keys: 'single', seed: 2 },
  { style: 'natural', keys: 'alternate', seed: 3 },
  { style: 'natural', keys: 'hybrid', seed: 9 },
];

/** Every field of the natural cursor's tuning at the same end of its range. */
export function tuningAtEnd(end: 0 | 1): NaturalTuning {
  const entries = Object.entries(NATURAL_TUNING_RANGES).map(([key, range]) => [
    key,
    key === 'kindBias' ? [0, 1, 2, 3].map(() => range[end]) : range[end],
  ]);
  return normalizeNaturalTuning(Object.fromEntries(entries));
}

/** The natural cursor with its tuning changed, and at both ends of every range. */
export const TUNED_STYLES: AutoCursorOptions[] = [
  {
    style: 'natural',
    seed: 4,
    tuning: { progressCap: 0.9, nearAway: 2, jumpArc: 1, departureSpread: 2, arriveSpeed: 0.8 },
  },
  { style: 'natural', keys: 'single', seed: 5, tuning: { followSlack: 1.15, scatter: 1.15 } },
  { style: 'natural', keys: 'alternate', seed: 6, tuning: tuningAtEnd(1) },
  { style: 'natural', seed: 7, tuning: tuningAtEnd(0) },
];

/** Signed angle swept around `centre` by `list` within [from, to]; positive is clockwise. */
export function sweptAngle(
  list: readonly CursorMoveInput[],
  centre: { x: number; y: number },
  from: number,
  to: number,
): number {
  let total = 0;
  let previous: number | null = null;
  for (const move of list) {
    if (move.time < from || move.time > to) continue;
    const angle = Math.atan2(move.y - centre.y, move.x - centre.x);
    if (previous !== null) {
      let delta = angle - previous;
      while (delta > Math.PI) delta -= 2 * Math.PI;
      while (delta < -Math.PI) delta += 2 * Math.PI;
      total += delta;
    }
    previous = angle;
  }
  return total;
}
