/** Checks and fixtures shared by the Auto cursor tests. */

import { expect } from 'vitest';
import { normalizeAutoCursor } from '../src/auto/auto-cursor.ts';
import type { AutoCursorOptions } from '../src/auto/auto-cursor.ts';
import { generateAutoInputs } from '../src/auto/auto.ts';
import { playInputs, sliderLastPoint } from '../src/game/playback.ts';
import type { AutoOptions } from '../src/auto/auto.ts';
import { createGame } from '../src/game/game.ts';
import type { CursorMoveInput, GameEvent, GameInput } from '../src/game/types.ts';
import type { HitObject, ProcessedBeatmap } from '../src/objects/types.ts';
import { PLAYFIELD_MARGIN } from '../src/auto/natural/types.ts';
import { makeMap, ofType } from './game-helpers.ts';
import { anticipation, gapExcursion, measureAuto } from './auto-measure.ts';

const CLICK_LIMIT = 0.85 + 1e-9;
export const FOLLOW_LIMIT = 2.1;
/** The bound off the chord of a gap, as a multiple of max(1 radius, 0.25 of its length) (sampled). */
const CHORD_LIMIT = 1.02;
/** Drift (at most 4 px) and wobble (at most 2.4 px) while resting. */
export const DRIFT_PX = 6.4;

export function moves(inputs: readonly GameInput[]): CursorMoveInput[] {
  return inputs.filter((input): input is CursorMoveInput => input.type === 'move');
}

/** The cursor at each press, in order. */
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
 */
export function expectWithinBounds(
  beatmap: ProcessedBeatmap,
  inputs: readonly GameInput[],
  cursor: AutoCursorOptions,
  play: PlayContext = {},
): ReturnType<typeof measureAuto> {
  const measured = measureAuto(beatmap, inputs);
  expect(measured.click).toBeLessThanOrEqual(CLICK_LIMIT);
  expect(measured.followToLast).toBeLessThanOrEqual(FOLLOW_LIMIT);
  if (cursor.style !== 'natural') {
    expect(measured.follow).toBeLessThanOrEqual(FOLLOW_LIMIT);
  } else {
    // Free moves stay near the straight line and near the playfield.
    const gaps = gapExcursion(beatmap, inputs, normalizeAutoCursor(cursor).follow);
    expect(gaps.offChord, `off the chord before object ${gaps.offChordAt}`).toBeLessThanOrEqual(
      CHORD_LIMIT,
    );
    expect(gaps.outside).toBeLessThanOrEqual(PLAYFIELD_MARGIN);
    expectNoForesight(beatmap, inputs, cursor, play);
  }
  return measured;
}

/** How the inputs were played: the DT rate. */
export interface PlayContext {
  readonly clockRate?: number;
}

/**
 * No foresight: until an object has appeared (the fade-in at
 * `time - preempt`) plus the reaction time (120 real ms), the natural
 * cursor does not move towards it. Projected onto the direction from where
 * the object before left the cursor to where it presses the object, the
 * cursor moves at most as far as it coasts while slowing down (half a
 * radius, plus drift and wobble), and after 250 ms only drifts.
 */
function expectNoForesight(
  beatmap: ProcessedBeatmap,
  inputs: readonly GameInput[],
  cursor: AutoCursorOptions,
  play: PlayContext,
): void {
  const reaction = 120 * (play.clockRate ?? 1);
  const objects = beatmap.hitObjects;
  const knownAt = (index: number): number =>
    objects[index]!.time - beatmap.difficulty.preempt + reaction;
  const leftAt = (index: number): number => naturalLeave(objects[index]!, cursor);
  const result = anticipation(beatmap, inputs, knownAt, leftAt);
  const R = beatmap.difficulty.radius;
  // The wander while waiting goes any way, the next object's too, by
  // at most its range from its middle (twice that between two moments).
  const wander = wanderRange(beatmap, cursor);
  expect(result.coast, `towards object ${result.coastAt} before it appeared`).toBeLessThanOrEqual(
    0.5 * R + DRIFT_PX + wander,
  );
  expect(result.rest, `towards object ${result.restAt} while resting`).toBeLessThanOrEqual(
    DRIFT_PX + 2 * wander,
  );
}

/** How far the natural cursor wanders from the middle of a rest at most: 0.6 sqrt(wander) radii. */
export function wanderRange(beatmap: ProcessedBeatmap, cursor: AutoCursorOptions): number {
  return 0.6 * beatmap.difficulty.radius * Math.sqrt(normalizeAutoCursor(cursor).wander);
}

/**
 * When the natural style is done with `object` (when nothing comes soon
 * after it): a slider's last scoring point, later with a follow above 0.5.
 */
export function naturalLeave(object: HitObject, cursor: AutoCursorOptions): number {
  if (object.kind !== 'slider') return object.endTime;
  const follow = normalizeAutoCursor(cursor).follow;
  const last = sliderLastPoint(object);
  return last + (object.endTime - last) * Math.max(0, (follow - 0.5) * 2);
}

/** `object` moved by (dx, dy), with everything that hangs on its position. */
function shifted(object: HitObject, dx: number, dy: number): HitObject {
  const move = (p: { x: number; y: number }) => ({ x: p.x + dx, y: p.y + dy });
  return {
    ...object,
    position: move(object.position),
    stackedPosition: move(object.stackedPosition),
    stackedEndPosition: move(object.stackedEndPosition),
  } as HitObject;
}

/**
 * No foresight, exactly: with object `index` moved elsewhere, or removed,
 * every cursor sample before it may be known (it has appeared, plus the
 * reaction time) is the same, bit for bit. Removing it is skipped where the
 * object after it is visible earlier (the cursor then heads for that one
 * instead of resting, which is allowed but not invariant).
 */
export function expectBlindTo(
  beatmap: ProcessedBeatmap,
  options: AutoOptions,
  index: number,
): number {
  const objects = beatmap.hitObjects;
  const doubleTime = options.mods?.find((mod) => mod.acronym === 'DT');
  const rate = doubleTime ? Number(doubleTime.settings?.speed_change ?? 1.5) : 1;
  const preempt = beatmap.difficulty.preempt;
  const knownAt = (k: number): number =>
    Math.min(objects[k]!.time - preempt + 120 * rate, objects[k]!.time);
  const until = knownAt(index);
  const base = moves(generateAutoInputs(beatmap, options));
  const object = objects[index]!;
  const dx = object.stackedPosition.x < 256 ? 97 : -97;
  const dy = object.stackedPosition.y < 192 ? 61 : -61;
  const variants: HitObject[][] = [
    objects.map((other, k) => (k === index ? shifted(other, dx, dy) : other)),
  ];
  // Removing it: the cursor may head for the object after it sooner when
  // that one is seen earlier, which is allowed but not invariant.
  const nextSeenEarlier = index + 1 < objects.length && knownAt(index + 1) < until;
  if (!nextSeenEarlier) {
    variants.push(
      objects
        .filter((_, k) => k !== index)
        .map((other, k) => (other.index === k ? other : ({ ...other, index: k } as HitObject))),
    );
  }
  let compared = 0;
  for (const hitObjects of variants) {
    const other = moves(generateAutoInputs({ ...beatmap, hitObjects }, options));
    for (let k = 0; k < base.length && base[k]!.time < until; k++) {
      expect(other[k], `object ${index}, sample ${k}`).toEqual(base[k]);
      compared++;
    }
  }
  return compared;
}

/** Whether two consecutive moves in [from, to] are at the same spot. */
export function standsStill(list: readonly CursorMoveInput[], from: number, to: number): boolean {
  let previous: CursorMoveInput | null = null;
  for (const move of list) {
    if (move.time < from) continue;
    if (move.time > to) break;
    if (previous && move.x === previous.x && move.y === previous.y) return true;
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

export const ALL_ZERO = {
  flow: 0,
  arrival: 0,
  scatter: 0,
  bow: 0,
  follow: 0,
  drift: 0,
  wander: 0,
} as const;
export const ALL_ONE = {
  flow: 1,
  arrival: 1,
  scatter: 1,
  bow: 1,
  follow: 1,
  drift: 1,
  wander: 1,
} as const;

export const STYLES: AutoCursorOptions[] = [
  { style: 'lazer' },
  { style: 'dancer' },
  { style: 'natural' },
  { style: 'natural', ...ALL_ZERO },
  { style: 'natural', ...ALL_ONE },
  { style: 'natural', seed: 9, flow: 1, scatter: 1, bow: 1, follow: 0, drift: 1, wander: 1 },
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
