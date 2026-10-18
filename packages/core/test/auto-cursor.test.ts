import { beforeAll, describe, expect, it } from 'vitest';
import {
  AUTO_CURSOR_DEFAULTS,
  createGame,
  generateAutoInputs,
  generateAutoInputsFrom,
  normalizeAutoCursor,
  parseBeatmap,
  playInputs,
  processBeatmap,
  sliderBallPositionAt,
  sliderLastPoint,
} from '../src/index.ts';
import type {
  AutoCursorOptions,
  AutoOptions,
  CursorMoveInput,
  GameEvent,
  GameInput,
  HitObject,
  ProcessedBeatmap,
  SpinnerState,
} from '../src/index.ts';
import { checkFollow } from '../src/game/natural-cursor.ts';
import type { NaturalObject, NaturalRun } from '../src/game/natural-cursor.ts';
import {
  NATURAL_SPIN_MAX,
  NATURAL_SPIN_SPEED,
  naturalSpinSpeed,
} from '../src/game/natural/spinner.ts';
import { PLAYFIELD_MARGIN } from '../src/game/natural/types.ts';
import { findLocalFile } from '../../../test-support/local-data.ts';
import { REAL_MAP_OSZ, describeWithRealMap } from './local-files.ts';
import { readZipTextEntries } from './zip-reader.ts';
import { makeMap, ofType } from './game-helpers.ts';
import {
  anticipation,
  gapExcursion,
  measureAuto,
  motionStats,
  naturalWaits,
} from './auto-measure.ts';
import { NATURAL_MOTION_REFERENCE } from './natural-motion-reference.ts';

// How Auto's cursor moves.

const CLICK_LIMIT = 0.85 + 1e-9;
const FOLLOW_LIMIT = 2.1;
/** The bound off the chord of a gap, as a multiple of max(1 radius, 0.25 of its length) (sampled). */
const CHORD_LIMIT = 1.02;
/** Drift (at most 4 px) and wobble (at most 2.4 px) while resting. */
const DRIFT_PX = 6.4;

function moves(inputs: readonly GameInput[]): CursorMoveInput[] {
  return inputs.filter((input): input is CursorMoveInput => input.type === 'move');
}

/** The cursor at each press, in order. */
function pressPositions(inputs: readonly GameInput[]): [number, number, number][] {
  let cursor = { x: 256, y: 192 };
  const result: [number, number, number][] = [];
  for (const input of inputs) {
    if (input.type === 'move') cursor = { x: input.x, y: input.y };
    if (input.type === 'press') result.push([input.time, cursor.x, cursor.y]);
  }
  return result;
}

/** The last move at or before `time`. */
function cursorAt(list: readonly CursorMoveInput[], time: number): CursorMoveInput {
  let found = list[0]!;
  for (const move of list) {
    if (move.time > time) break;
    found = move;
  }
  return found;
}

function expectPerfect(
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
function expectWithinBounds(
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
interface PlayContext {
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
function wanderRange(beatmap: ProcessedBeatmap, cursor: AutoCursorOptions): number {
  return 0.6 * beatmap.difficulty.radius * Math.sqrt(normalizeAutoCursor(cursor).wander);
}

/**
 * When the natural style is done with `object` (when nothing comes soon
 * after it): a slider's last scoring point, later with a follow above 0.5.
 */
function naturalLeave(object: HitObject, cursor: AutoCursorOptions): number {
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
function expectBlindTo(beatmap: ProcessedBeatmap, options: AutoOptions, index: number): number {
  const objects = beatmap.hitObjects;
  const rate = options.mods?.includes('DT') ? (options.dtRate ?? 1.5) : 1;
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
function standsStill(list: readonly CursorMoveInput[], from: number, to: number): boolean {
  let previous: CursorMoveInput | null = null;
  for (const move of list) {
    if (move.time < from) continue;
    if (move.time > to) break;
    if (previous && move.x === previous.x && move.y === previous.y) return true;
    previous = move;
  }
  return false;
}

describe('normalizeAutoCursor', () => {
  it('fills in the defaults, with the lazer style', () => {
    expect(AUTO_CURSOR_DEFAULTS).toEqual({
      style: 'lazer',
      flow: 0.5,
      arrival: 0,
      scatter: 0.5,
      bow: 0.5,
      follow: 0.5,
      drift: 0.5,
      wander: 0.5,
      seed: 1,
    });
    for (const value of [undefined, null, 3, 'natural', {}]) {
      expect(normalizeAutoCursor(value)).toEqual(AUTO_CURSOR_DEFAULTS);
    }
  });

  it('clamps and rounds', () => {
    expect(
      normalizeAutoCursor({
        style: 'natural',
        flow: 2,
        arrival: -1,
        scatter: Number.NaN,
        bow: 0.3,
        follow: '1',
        drift: 1,
        wander: -2,
        seed: 0,
      }),
    ).toEqual({
      style: 'natural',
      flow: 1,
      arrival: 0,
      scatter: 0.5,
      bow: 0.3,
      follow: 0.5,
      drift: 1,
      wander: 0,
      seed: 1,
    });
    expect(normalizeAutoCursor({ style: 'dancer', seed: 2.6 })).toMatchObject({
      style: 'dancer',
      seed: 3,
    });
    expect(normalizeAutoCursor({ seed: 1e12 }).seed).toBe(2 ** 31 - 1);
    expect(normalizeAutoCursor({ seed: Number.POSITIVE_INFINITY }).seed).toBe(1);
    expect(normalizeAutoCursor({ style: 'now' }).style).toBe('lazer');
  });
});

// Circles, a stack, a stream, sliders with ticks and repeats, a short
// slider and spinners.
const SYNTHETIC = (() => {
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

const ALL_ZERO = {
  flow: 0,
  arrival: 0,
  scatter: 0,
  bow: 0,
  follow: 0,
  drift: 0,
  wander: 0,
} as const;
const ALL_ONE = {
  flow: 1,
  arrival: 1,
  scatter: 1,
  bow: 1,
  follow: 1,
  drift: 1,
  wander: 1,
} as const;

const STYLES: AutoCursorOptions[] = [
  { style: 'lazer' },
  { style: 'dancer' },
  { style: 'natural' },
  { style: 'natural', ...ALL_ZERO },
  { style: 'natural', ...ALL_ONE },
  { style: 'natural', seed: 9, flow: 1, scatter: 1, bow: 1, follow: 0, drift: 1, wander: 1 },
];

/** Signed angle swept around `centre` by `list` within [from, to]; positive is clockwise. */
function sweptAngle(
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

describe('Auto cursor styles (synthetic map)', () => {
  const { beatmap } = SYNTHETIC;

  it.each(STYLES)('%j: perfect, within the bounds', (cursor) => {
    for (const travel of [true, false]) {
      const inputs = generateAutoInputs(beatmap, { cursor, travel });
      expectPerfect(beatmap, inputs);
      const measured = expectWithinBounds(beatmap, inputs, cursor);
      expect(measured.sliders).toBe(12);
      // Inputs come sorted.
      for (let i = 1; i < inputs.length; i++) {
        expect(inputs[i]!.time).toBeGreaterThanOrEqual(inputs[i - 1]!.time);
      }
    }
  });

  it('a circle during a slider is still clicked on time, as before (a documented limit)', () => {
    const map = makeMap({
      hitObjects: [
        '100,100,1000,1,0',
        '100,200,1500,2,0,L|450:200,1,350',
        '300,320,2000,1,0',
        '200,100,3200,1,0',
      ],
    });
    const results = (cursor: AutoCursorOptions) => {
      const game = createGame(map, { mods: ['NF'] });
      playInputs(game, generateAutoInputs(map, { cursor }));
      return game.objects.map((state) => state.result);
    };
    const reference = results({ style: 'lazer' });
    expect(reference[2]).toBe(300);
    for (const cursor of STYLES) {
      if (cursor.style !== 'natural') {
        expect(results(cursor)).toEqual(reference);
        continue;
      }
      // 'natural' plays them the same way but does not set off towards the
      // last circle before it appears, so the slider keeps the cursor after
      // the circle: never worse than lazer.
      const natural = results(cursor);
      natural.forEach((result, i) => {
        expect(result!).toBeGreaterThanOrEqual(reference[i]!);
      });
    }
  });

  it("is 'lazer' by default", () => {
    expect(generateAutoInputs(beatmap)).toEqual(
      generateAutoInputs(beatmap, { cursor: { style: 'lazer' } }),
    );
    expect(generateAutoInputs(beatmap, { cursor: {} })).toEqual(generateAutoInputs(beatmap));
  });

  const spinners = beatmap.hitObjects.filter((object) => object.kind === 'spinner');
  const spinnerMoves = (cursor: AutoCursorOptions) =>
    moves(generateAutoInputs(beatmap, { cursor })).filter((move) =>
      spinners.some((object) => move.time >= object.time && move.time <= object.endTime),
    );

  it("'lazer' and 'dancer' play spinners the same way", () => {
    const reference = spinnerMoves({ style: 'lazer' });
    expect(reference.length).toBeGreaterThan(6 * 100);
    expect(spinnerMoves({ style: 'dancer' })).toEqual(reference);
  });

  it("'natural' spins counter-clockwise at about 380 rpm and clears every spinner", () => {
    for (const cursor of STYLES.filter((options) => options.style === 'natural')) {
      const list = moves(generateAutoInputs(beatmap, { cursor }));
      for (const spinner of spinners) {
        const swept = sweptAngle(list, spinner.stackedPosition, spinner.time, spinner.endTime);
        const speed = -swept / (spinner.endTime - spinner.time);
        // 380 rpm is 0.0398 rad/ms; the spin-up and the wandering centre take a little off.
        expect(speed).toBeGreaterThan(0.034);
        expect(speed).toBeLessThan(0.042);
      }
      const game = createGame(beatmap);
      playInputs(game, generateAutoInputs(beatmap, { cursor }));
      for (const spinner of spinners) {
        const state = game.objects[spinner.index] as SpinnerState;
        expect(state.result).toBe(300);
        expect(state.spins).toBeGreaterThanOrEqual(state.requiredSpins);
      }
    }
  });

  it("'natural' spins faster when a spinner needs it (short spinners at OD 10)", () => {
    // 380 rpm keeps 15 % above the required rate after the spin-up for the
    // long spinner, not for the short ones: they are spun faster, the
    // shortest at the style's cap.
    expect(naturalSpinSpeed(1500, 10)).toBe(NATURAL_SPIN_SPEED);
    expect(naturalSpinSpeed(400, 10)).toBeGreaterThan(NATURAL_SPIN_SPEED);
    expect(naturalSpinSpeed(400, 10)).toBeLessThan(NATURAL_SPIN_MAX);
    expect(naturalSpinSpeed(300, 10)).toBe(NATURAL_SPIN_MAX);
    const map = makeMap({
      od: 10,
      hitObjects: [
        '100,100,1000,1,0',
        '256,192,1500,12,0,1800',
        '400,300,2300,1,0',
        '256,192,2800,12,0,3200',
        '100,300,3700,1,0',
        '256,192,4200,12,0,5700',
        '400,100,6200,1,0',
      ],
    });
    for (const cursor of [{ style: 'natural' }, { style: 'natural', ...ALL_ZERO }] as const) {
      const inputs = generateAutoInputs(map, { cursor });
      expectPerfect(map, inputs);
      const list = moves(inputs);
      const game = createGame(map);
      playInputs(game, inputs);
      const speeds: number[] = [];
      for (const spinner of map.hitObjects.filter((object) => object.kind === 'spinner')) {
        const state = game.objects[spinner.index] as SpinnerState;
        expect(state.requiredSpins).toBeGreaterThan(0);
        expect(state.result).toBe(300);
        // After the 120 ms spin-up.
        const from = spinner.time + 120;
        const swept = sweptAngle(list, spinner.stackedPosition, from, spinner.endTime);
        speeds.push(-swept / (spinner.endTime - spinner.time - 120));
      }
      const [short, middle, long] = speeds as [number, number, number];
      expect(long).toBeLessThan(0.042);
      expect(middle).toBeGreaterThan(long * 1.05);
      expect(short).toBeGreaterThan(middle);
      // Never above the game's cap (0.05 rad/ms) even with the speed's 6 % wave.
      expect(short).toBeLessThan(0.05);
    }
  });

  it("'natural' checks its slider follow: a cursor far off the ball is flagged", () => {
    const slider: NaturalObject = {
      kind: 'slider',
      index: 0,
      t: 1000,
      end: 1200,
      x: 100,
      y: 100,
      ex: 300,
      ey: 100,
      last: 1164,
      checks: [1100, 1164],
      notBefore: Number.NEGATIVE_INFINITY,
    };
    const ball = (time: number): [number, number] => [100 + (time - 1000), 100];
    const run: NaturalRun = {
      radius: 30,
      od: 5,
      objects: [slider],
      ballAt: (_, time) => ball(time),
      start: null,
      nextTime: null,
      endHold: true,
      nextKnown: null,
      clockRate: 1,
      interval: 8,
    };
    expect(checkFollow(run, ball, 1.9)).toEqual([]);
    // 1.9 radii is 57 px: on the ball until 1100, then 60 px below it.
    const off = (time: number): [number, number] =>
      time < 1100 ? ball(time) : [ball(time)[0], 160];
    expect(checkFollow(run, off, 1.9)).toEqual([0]);
    expect(checkFollow(run, off, 2.1)).toEqual([]);
  });

  it("'natural' after a hit whose next object is seen only on the way into it", () => {
    // AR 5: the third circle is seen (+120 ms) 80 ms before the second is
    // hit, after the move into the second began (at the first, 200 ms
    // before): the second's velocity is that of coming to rest; the long
    // move on starts with less of it.
    for (const time of [3900, 4000, 4060]) {
      for (const y of [60, 340]) {
        const map = makeMap({
          ar: 5,
          hitObjects: [
            '60,192,2800,1,0',
            '300,192,3000,1,0',
            `300,${y},${time},1,0`,
            '100,192,6000,1,0',
          ],
        });
        for (const flow of [0.5, 1]) {
          const cursor: AutoCursorOptions = { style: 'natural', flow };
          const inputs = generateAutoInputs(map, { cursor });
          expectPerfect(map, inputs);
          expectWithinBounds(map, inputs, cursor);
        }
      }
    }
  });

  it("'natural' leaves overlapping objects from the one that ends last, no worse than 'lazer'", () => {
    // A tap during a slider: the run after starts where the slider ends.
    const map = makeMap({
      hitObjects: [
        '256,40,1000,2,0,L|256:20,4,40',
        '400,192,1200,1,0',
        '256,350,2400,1,0',
        '100,192,2800,1,0',
      ],
    });
    const counts = (cursor: AutoCursorOptions) => {
      const game = createGame(map);
      playInputs(game, generateAutoInputs(map, { cursor }));
      return game.counts;
    };
    const natural = counts({ style: 'natural' });
    const lazer = counts({ style: 'lazer' });
    expect(natural.count300).toBeGreaterThanOrEqual(lazer.count300);
    expect(natural.countMiss).toBeLessThanOrEqual(lazer.countMiss);
    expect(natural.count300).toBe(map.hitObjects.length);
  });

  it("'natural' clicks the head of a slider shorter than half a millisecond", () => {
    const map = makeMap({
      ar: 7.4,
      hitObjects: [
        '365,242,7804,2,0,L|375:252,7,53',
        '367,238,9743,2,0,L|377:248,1,0.01',
        '136,191,9943,2,0,L|146:201,1,9',
      ],
    });
    const slider = map.hitObjects[1]!;
    expect(slider.endTime - slider.time).toBeLessThan(0.5);
    const inputs = generateAutoInputs(map, { cursor: { style: 'natural' } });
    expectPerfect(map, inputs);
    // The head is a keypoint of its own: a move at its time.
    expect(moves(inputs).some((m) => m.time === slider.time)).toBe(true);
  });

  it("'lazer' eases out on a straight line; 'dancer' bends and arrives on time", () => {
    const map = makeMap({
      hitObjects: ['100,100,1000,1,0', '400,100,2000,1,0', '400,300,3000,1,0'],
    });
    const lazer = moves(generateAutoInputs(map, { cursor: { style: 'lazer' } }));
    // The sample at 1248: u = 0.248, so u * (2 - u) of the way.
    const quarter = cursorAt(lazer, 1250);
    expect(quarter.time).toBe(1248);
    expect(quarter.x).toBeCloseTo(100 + 300 * 0.248 * 1.752, 9);
    expect(quarter.y).toBeCloseTo(100, 9);
    const dancer = moves(generateAutoInputs(map, { cursor: { style: 'dancer' } }));
    // Into the third circle the curve leaves rightwards (the way it came) before turning down.
    const early = cursorAt(dancer, 2200);
    expect(early.x).toBeGreaterThan(400.5);
    expect(cursorAt(dancer, 3000)).toMatchObject({ x: 400, y: 300 });
  });

  it("'natural' is deterministic, and the seed changes it", () => {
    for (const cursor of STYLES.filter((options) => options.style === 'natural')) {
      expect(generateAutoInputs(beatmap, { cursor })).toEqual(
        generateAutoInputs(beatmap, { cursor }),
      );
      expect(generateAutoInputs(beatmap, { cursor: { ...cursor, seed: 77 } })).not.toEqual(
        generateAutoInputs(beatmap, { cursor }),
      );
    }
  });

  it("'natural' leaves a slider after its last scoring point, unless the follow is tightest", () => {
    // A long slider, then a circle far away soon after its end.
    const map = makeMap({
      hitObjects: ['100,100,1000,2,0,L|450:100,1,350', '100,350,2350,1,0'],
    });
    const slider = map.hitObjects[0]!;
    const distanceAtEnd = (cursor: AutoCursorOptions) => {
      const inputs = generateAutoInputs(map, { cursor });
      expectPerfect(map, inputs);
      const measured = measureAuto(map, inputs);
      const at = cursorAt(moves(inputs), slider.endTime - 1);
      const ball = sliderBallPositionAt(slider as never, slider.endTime - 1);
      return { measured, off: Math.hypot(at.x - ball.x, at.y - ball.y) / map.difficulty.radius };
    };
    const loose = distanceAtEnd({ style: 'natural' });
    expect(loose.measured.followToLast).toBeLessThanOrEqual(FOLLOW_LIMIT);
    expect(loose.off).toBeGreaterThan(0.1);
    const tight = distanceAtEnd({ style: 'natural', follow: 1 });
    expect(tight.measured.follow).toBeLessThanOrEqual(1);
  });

  it("'natural': a stack is swept slowly, never standing still", () => {
    const map = makeMap({
      hitObjects: [
        '100,100,1000,1,0',
        ...Array.from({ length: 6 }, (_, i) => `300,200,${2000 + 150 * i},1,0`),
        '100,300,3500,1,0',
      ],
    });
    for (const cursor of STYLES.filter((options) => options.style === 'natural')) {
      if (cursor.drift === 0) continue;
      for (const seed of [1, 2, 3]) {
        const inputs = generateAutoInputs(map, { cursor: { ...cursor, seed } });
        expectPerfect(map, inputs);
        expect(standsStill(moves(inputs), 2000, 2750)).toBe(false);
        const clicks = pressPositions(inputs).slice(1, 7);
        expect(new Set(clicks.map(([, x, y]) => `${x},${y}`)).size).toBe(6);
      }
    }
  });

  it("'natural' does not set off before an object appears", () => {
    // AR 9: each object appears 600 ms before it, and the cursor may set off
    // 120 ms later. Objects 1500 and 4500 ms apart, circles and sliders.
    const objectAt = (i: number, time: number, x: number, y: number): string =>
      i % 3 === 1 ? `${x},${y},${time},2,0,L|${x + 60}:${y},1,60` : `${x},${y},${time},1,0`;
    const times = [1000, 2500, 7000, 8500, 13000, 14500, 19000];
    const place = (i: number): [number, number] => [80 + 50 * i, 100 + 60 * (i % 3)];
    const build = (moved: number): ProcessedBeatmap =>
      makeMap({
        hitObjects: times.map((time, i) => {
          const [x, y] = i === moved ? [420, 330] : place(i);
          return objectAt(i, time, x, y);
        }),
      });
    const map = build(-1);
    const R = map.difficulty.radius;
    expect(map.difficulty.preempt).toBe(600);
    for (const cursor of STYLES) {
      if (cursor.style !== 'natural') continue;
      const inputs = generateAutoInputs(map, { cursor });
      expectPerfect(map, inputs);
      expectWithinBounds(map, inputs, cursor);
      const list = moves(inputs);
      for (let i = 1; i < times.length; i++) {
        const before = map.hitObjects[i - 1]!;
        const knownAt = times[i]! - 600 + 120;
        const left = naturalLeave(before, cursor);
        const from = cursorAt(list, left);
        // Up to then the cursor only slows down to rest (at most half a
        // radius), drifts (at most 4 px) and wobbles (at most 2.4 px).
        // With the wander, within a radius of where it left (the rest's bound).
        const reach = Math.min(R, 0.5 * R + DRIFT_PX + wanderRange(map, cursor));
        for (const move of list) {
          if (move.time < left || move.time > knownAt) continue;
          expect(
            Math.hypot(move.x - from.x, move.y - from.y),
            `${cursor.style} before ${i} at ${move.time}`,
          ).toBeLessThanOrEqual(reach);
        }
        // And nothing up to then depends on where that object is: the
        // landing spot, the slider lean, the bow and the way out are the
        // same with the object somewhere else.
        const other = moves(generateAutoInputs(build(i), { cursor }));
        const upTo = (l: CursorMoveInput[]) => l.filter((move) => move.time <= knownAt);
        expect(upTo(other), `${cursor.style}, object ${i} moved`).toEqual(upTo(list));
      }
    }
  });

  it("'natural' under DT waits for the appearance in beatmap time, reacting in real time", () => {
    // Preempt stays 600 ms of beatmap time; the 120 ms reaction is 120 x rate.
    // Without the wander, so that the rest only drifts.
    const map = makeMap({
      hitObjects: ['100,100,1000,1,0', '400,300,4000,1,0', '100,300,7000,1,0'],
    });
    const cursor = { style: 'natural', wander: 0 } as const;
    for (const dtRate of [1.5, 2]) {
      const inputs = generateAutoInputs(map, { cursor, mods: ['DT'], dtRate });
      expectPerfect(map, inputs, { mods: ['DT'], dtRate });
      expectWithinBounds(map, inputs, cursor, { clockRate: dtRate });
      const list = moves(inputs);
      for (const time of [4000, 7000]) {
        const knownAt = time - 600 + 120 * dtRate;
        const resting = list.filter((m) => m.time >= time - 2500 && m.time <= knownAt);
        const first = resting[0]!;
        for (const m of resting) {
          expect(Math.hypot(m.x - first.x, m.y - first.y)).toBeLessThanOrEqual(DRIFT_PX);
        }
        // It has set off 100 ms after that.
        const later = cursorAt(list, knownAt + 100);
        expect(Math.hypot(later.x - first.x, later.y - first.y)).toBeGreaterThan(DRIFT_PX);
      }
    }
  });

  it("'natural' is blind to objects before they appear (random maps around preempt - 120)", () => {
    // Gaps clustered around the time it takes an object to appear (preempt
    // minus the reaction time) on both sides, and some short ones; circles,
    // sliders and spinners; random option values; DT.
    let state = 77;
    const next = (): number => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return state / 0x7fffffff;
    };
    let compared = 0;
    for (let trial = 0; trial < 40; trial++) {
      const ar = [3, 5, 7, 9, 10][Math.floor(next() * 5)]!;
      const preempt = ar < 5 ? 1200 + (600 * (5 - ar)) / 5 : 1200 - (750 * (ar - 5)) / 5;
      const hitObjects: string[] = [];
      let time = 1000;
      const count = 6 + Math.floor(next() * 5);
      for (let k = 0; k < count; k++) {
        const t = Math.round(time);
        const x = 20 + Math.floor(next() * 470);
        const y = 20 + Math.floor(next() * 340);
        const kind = next();
        if (kind < 0.12 && k > 0) {
          const d = 400 + Math.floor(next() * 600);
          hitObjects.push(`256,192,${t},12,0,${t + d}`);
          time += d;
        } else if (kind < 0.55) {
          const length = 30 + Math.floor(next() * 150);
          const repeats = 1 + Math.floor(next() * 2);
          hitObjects.push(
            `${x},${y},${t},2,0,L|${Math.min(500, x + length)}:${y},${repeats},${length}`,
          );
          time += (length / 140) * 500 * repeats;
        } else {
          hitObjects.push(`${x},${y},${t},1,0`);
        }
        const gap = next() < 0.7 ? preempt - 120 + (next() - 0.5) * 160 : 80 + next() * 300;
        time += Math.max(30, gap);
      }
      const map = makeMap({ ar, hitObjects });
      const cursor: AutoCursorOptions = {
        style: 'natural',
        flow: next(),
        arrival: next() < 0.3 ? next() : 0,
        scatter: next(),
        bow: next(),
        follow: next(),
        drift: next(),
        wander: next(),
        seed: 1 + Math.floor(next() * 1000),
      };
      const options: AutoOptions =
        next() < 0.25 ? { cursor, mods: ['DT'], dtRate: 1.5 } : { cursor };
      const game = createGame(map, options.mods ? { mods: options.mods, dtRate: 1.5 } : {});
      playInputs(game, generateAutoInputs(map, options));
      expect(game.counts.count300).toBe(map.hitObjects.length);
      for (let index = 1; index < map.hitObjects.length; index++) {
        compared += expectBlindTo(map, options, index);
      }
    }
    expect(compared).toBeGreaterThan(10000);
  });

  it("'natural' holds a slider until its last scoring point, after the tail judgement", () => {
    // A tick of the last span 18 ms before the end.
    const tick = makeMap({
      hitObjects: ['100,100,1000,1,0', '268,9,2000,2,0,L|92:233,1,285', '512,0,3018,1,0'],
    });
    const slider = tick.hitObjects[1]!;
    expect(slider.kind === 'slider' && sliderLastPoint(slider)).toBeGreaterThan(
      slider.kind === 'slider' ? slider.tailJudgeTime : 0,
    );
    for (let seed = 1; seed <= 20; seed++) {
      for (const cursor of [
        { style: 'natural', seed },
        { style: 'natural', seed, ...ALL_ZERO },
      ] as const) {
        const inputs = generateAutoInputs(tick, { cursor });
        expectPerfect(tick, inputs);
        expectWithinBounds(tick, inputs, cursor);
      }
    }
    // A buzz slider: repeats of a 6 px span, the last ones after the tail judgement.
    const buzz = makeMap({
      cs: 7,
      hitObjects: ['200,200,1500,2,0,L|206:200,9,6', '500,380,1733,1,0'],
    });
    for (const cursor of [
      { style: 'natural', flow: 1, follow: 0 },
      { style: 'natural' },
      { style: 'natural', ...ALL_ONE },
      { style: 'natural', ...ALL_ZERO },
    ] as const) {
      const inputs = generateAutoInputs(buzz, { cursor });
      expectPerfect(buzz, inputs);
      expectWithinBounds(buzz, inputs, cursor);
    }
  });

  it("'natural' rests until the next object appears, then sets off in time", () => {
    // A fast slider, then 8 s to a circle across the playfield, which
    // appears 600 ms before it (AR 9): the cursor sets off 120 ms later.
    const map = makeMap({
      hitObjects: ['50,50,1000,2,0,L|450:50,1,400', '60,330,10500,1,0', '400,300,10800,1,0'],
    });
    const slider = map.hitObjects[0]!;
    const R = map.difficulty.radius;
    for (const cursor of STYLES.filter((options) => options.style === 'natural')) {
      for (const seed of [1, 2, 3]) {
        const options = { ...cursor, seed };
        const inputs = generateAutoInputs(map, { cursor: options });
        expectPerfect(map, inputs);
        expectWithinBounds(map, inputs, options);
        const list = moves(inputs);
        const knownAt = 10500 - 600 + 120;
        const left = cursorAt(list, naturalLeave(slider, options));
        // At rest (only drifting) from 300 ms after the slider until the circle is known.
        const rest = list.filter((m) => m.time >= slider.endTime + 300 && m.time <= knownAt);
        const wander = wanderRange(map, options);
        for (const m of rest) {
          expect(Math.hypot(m.x - left.x, m.y - left.y)).toBeLessThanOrEqual(
            Math.min(R, 0.5 * R + DRIFT_PX + wander),
          );
        }
        const spread = Math.max(...rest.map((m) => Math.hypot(m.x - rest[0]!.x, m.y - rest[0]!.y)));
        expect(spread).toBeLessThanOrEqual(DRIFT_PX + 2 * wander);
        // Then it gets there in time; with arrival 1 it rushes and waits on
        // the circle (landing spot within 0.8 radii, drift 4 px, wobble 1.7 px).
        if (options.arrival === 1) {
          const circle = map.hitObjects[1]!.stackedPosition;
          for (const m of list.filter((move) => move.time >= 10400 && move.time <= 10500)) {
            expect(Math.hypot(m.x - circle.x, m.y - circle.y)).toBeLessThanOrEqual(0.8 * R + 6);
          }
        }
      }
    }
  });

  it("'natural': the slider lean and the landing spot use the next object once it is known", () => {
    // AR 10: the last circle appears 450 ms before it and is known 120 ms
    // later, 870, before the move into the slider (from 980) begins:
    // moving it changes the slider's landing spot and its lean.
    const build = (x: number): ProcessedBeatmap =>
      makeMap({
        ar: 10,
        hitObjects: [
          '300,300,700,1,0',
          '200,250,900,1,0',
          '150,200,980,1,0',
          '100,100,1050,2,0,L|130:100,1,30',
          `${x},300,1200,1,0`,
        ],
      });
    const a = moves(generateAutoInputs(build(400), { cursor: { style: 'natural' } }));
    const b = moves(generateAutoInputs(build(20), { cursor: { style: 'natural' } }));
    expect(cursorAt(a, 1050)).not.toEqual(cursorAt(b, 1050));
  });

  it("'natural' with travel off: moves only while playing the objects, on the same path", () => {
    for (const cursor of STYLES.filter((options) => options.style === 'natural')) {
      const inputs = generateAutoInputs(beatmap, { cursor, travel: false });
      const full = generateAutoInputs(beatmap, { cursor });
      const objects = beatmap.hitObjects;
      const onPath = new Set(moves(full).map((move) => `${move.time},${move.x},${move.y}`));
      for (const move of moves(inputs)) {
        expect(objects.some((o) => move.time >= o.time && move.time <= o.endTime)).toBe(true);
        expect(onPath.has(`${move.time},${move.x},${move.y}`)).toBe(true);
      }
      expect(pressPositions(inputs)).toEqual(pressPositions(full));
      expect(inputs.filter((input) => input.type !== 'move')).toEqual(
        full.filter((input) => input.type !== 'move'),
      );
    }
  });
});

// ---------------------------------------------------------------- real maps

/** Option sets for 'natural', named as in `NATURAL_MOTION_REFERENCE`. */
const NATURAL_CASES: [string, AutoCursorOptions][] = [
  ['defaults', {}],
  ...(['flow', 'arrival', 'scatter', 'bow', 'follow', 'drift', 'wander'] as const).flatMap((key) =>
    [0, 1].map((value): [string, AutoCursorOptions] => [`${key}=${value}`, { [key]: value }]),
  ),
  ['all0', ALL_ZERO],
  ['all1', ALL_ONE],
  ['seed=2', { seed: 2 }],
  ['seed=3', { seed: 3 }],
  ['seed=7', { seed: 7 }],
].map(([name, options]) => [name as string, { style: 'natural', ...(options as object) }]);

/**
 * Option sets with continuous random values (a fixed stream, so the same
 * every run), plus one that missed a repeat of a DiffD buzz slider when
 * the cursor left at the tail judgement.
 */
const RANDOM_CASES: AutoCursorOptions[] = (() => {
  let state = 20261017;
  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const cases: AutoCursorOptions[] = Array.from({ length: 6 }, () => ({
    style: 'natural',
    flow: next(),
    arrival: next(),
    scatter: next(),
    bow: next(),
    follow: next(),
    drift: next(),
    wander: next(),
    seed: 1 + Math.floor(next() * 100000),
  }));
  cases.push({
    style: 'natural',
    flow: 0.958,
    arrival: 0.293,
    scatter: 0.618,
    bow: 0.867,
    follow: 0.324,
    drift: 0.979,
    seed: 75035,
  });
  return cases;
})();

/**
 * How much worse than the reference the 60 fps measures may be: still frames
 * in percentage points (with the rounding of the table), and sudden starts
 * or stops. Small: the measures must not get noticeably worse.
 */
const MOTION_SLACK = { still: 0.25, count: 5 };
/**
 * With arrival 1 the cursor waits on the note: the style keeps it within a
 * few pixels where the prototype let it wander up to 20 px, so a few more
 * frames are still (measured: at most about 0.3 percentage points).
 */
const WAIT_STILL_SLACK = 0.35;

/**
 * Cases in which stacks and kick sliders must keep moving: the defaults and
 * each control at either end. With every control at 0 the cursor
 * stops on every note by design (flow 0), and stacks with it.
 */
const KEEPS_MOVING = (name: string): boolean => name !== 'all0';

/**
 * Stacks (consecutive circles within 0.3 radii and 300 ms) and kick
 * sliders (last scoring point less than 70 ms after the head, the ball moving at
 * least half a radius): the cursor never stands still between two samples,
 * and covers at least 0.02 radii during a kick slider. Returns how many of
 * each were checked, and the median ratio of the cursor's to the ball's path
 * over the kick sliders.
 */
function checkKeepsMoving(
  beatmap: ProcessedBeatmap,
  list: readonly CursorMoveInput[],
): { stacks: number; kicks: number; kickRatio: number } {
  const R = beatmap.difficulty.radius;
  const objects = beatmap.hitObjects;
  let stacks = 0;
  const ratios: number[] = [];
  for (let i = 0; i < objects.length; i++) {
    const a = objects[i]!;
    const b = objects[i + 1];
    const apart = b
      ? Math.hypot(
          a.stackedPosition.x - b.stackedPosition.x,
          a.stackedPosition.y - b.stackedPosition.y,
        )
      : Number.POSITIVE_INFINITY;
    const stacked = b && b.time - a.time <= 300 && apart < 0.3 * R;
    if (stacked && a.kind === 'circle' && b.kind === 'circle') {
      stacks++;
      expect(standsStill(list, a.time, b.time), `stack ${i} -> ${i + 1}`).toBe(false);
    }
    if (a.kind === 'slider' && sliderLastPoint(a) - a.time < 70) {
      let ball = 0;
      let previous = sliderBallPositionAt(a, a.time);
      for (let time = a.time + 4; time <= a.endTime; time += 4) {
        const next = sliderBallPositionAt(a, time);
        ball += Math.hypot(next.x - previous.x, next.y - previous.y);
        previous = next;
      }
      if (ball < 0.5 * R) continue;
      let travelled = 0;
      let last: CursorMoveInput | null = null;
      for (const move of list) {
        if (move.time < a.time) continue;
        if (move.time > a.endTime) break;
        if (last) travelled += Math.hypot(move.x - last.x, move.y - last.y);
        last = move;
      }
      expect(travelled / R, `kick slider ${i}`).toBeGreaterThanOrEqual(0.02);
      expect(standsStill(list, a.time, a.endTime), `kick slider ${i}`).toBe(false);
      ratios.push(travelled / ball);
    }
  }
  ratios.sort((x, y) => x - y);
  return { stacks, kicks: ratios.length, kickRatio: ratios[ratios.length >> 1] ?? 0 };
}

/**
 * Inputs for the part of `beatmap` from `from` to `to` (with 2.5 s before
 * and 1.5 s after, as the cursor study's segments), generated alone.
 */
function segmentInputs(
  beatmap: ProcessedBeatmap,
  from: number,
  to: number,
  cursor: AutoCursorOptions,
): { inputs: GameInput[]; first: number; last: number } {
  const hitObjects = beatmap.hitObjects.filter(
    (object) => object.endTime >= from - 2500 && object.time <= to + 1500,
  );
  const part = { ...beatmap, hitObjects } as ProcessedBeatmap;
  // Away from the ends of the part, where it does not know the objects around it.
  return {
    inputs: generateAutoInputs(part, { cursor }),
    first: hitObjects[2]?.time ?? to,
    last: hitObjects[hitObjects.length - 3]?.time ?? from,
  };
}

/** The checks of 'natural' over a set of real difficulties. */
function naturalOnRealMaps(
  load: () => Promise<Map<string, ProcessedBeatmap>>,
  maxCombos: [string, number][],
): void {
  const byVersion = new Map<string, ProcessedBeatmap>();
  beforeAll(async () => {
    for (const [version, beatmap] of await load()) byVersion.set(version, beatmap);
  });

  it.each(maxCombos)(
    '%s: every option set: all 300s, full combo, within the bounds, motion within the reference',
    (version, maxCombo) => {
      const beatmap = byVersion.get(version)!;
      expect(beatmap.maxCombo).toBe(maxCombo);
      const report: string[] = [];
      for (const [name, cursor] of NATURAL_CASES) {
        const inputs = generateAutoInputs(beatmap, { cursor });
        expectPerfect(beatmap, inputs, {}, maxCombo);
        const measured = expectWithinBounds(beatmap, inputs, cursor);
        expect(measured.clicks).toBe(
          beatmap.hitObjects.filter((object) => object.kind !== 'spinner').length,
        );
        // Left out: where the style rests until the next object appears.
        const follow = normalizeAutoCursor(cursor).follow;
        const motion = motionStats(beatmap, inputs, naturalWaits(beatmap, follow));
        // The style bounds free moves and does not look ahead where the
        // prototype did, which changes frames here and there (measured: at
        // most 25 more still frames in about 11000, five starts or stops
        // more; in other places fewer).
        // The prototype had no wander, which only acts in the waits left out.
        const reference = name.startsWith('wander=') ? 'defaults' : name;
        const [still, starts, stops] = NATURAL_MOTION_REFERENCE[reference]![version]!;
        const stillSlack = cursor.arrival === 1 ? WAIT_STILL_SLACK : MOTION_SLACK.still;
        expect(motion.still * 100, `${name}: still`).toBeLessThanOrEqual(still + stillSlack);
        expect(motion.starts, `${name}: sudden starts`).toBeLessThanOrEqual(
          starts + MOTION_SLACK.count,
        );
        expect(motion.stops, `${name}: sudden stops`).toBeLessThanOrEqual(
          stops + MOTION_SLACK.count,
        );
        if (KEEPS_MOVING(name)) {
          const kept = checkKeepsMoving(beatmap, moves(inputs));
          if (name === 'defaults' && kept.kicks > 0) expect(kept.kickRatio).toBeGreaterThan(0.8);
          if (name === 'defaults') report.push(`stacks ${kept.stacks}, kick sliders ${kept.kicks}`);
        }
        report.push(
          `${name}: click ${measured.click.toFixed(3)} ` +
            `follow-to-last ${measured.followToLast.toFixed(3)}`,
        );
      }
      console.log(`${version}: ${report.join('; ')}`);
    },
  );

  it.each(maxCombos)(
    '%s: random option values: all 300s, full combo, within the bounds',
    (version, maxCombo) => {
      const beatmap = byVersion.get(version)!;
      for (const cursor of RANDOM_CASES) {
        const inputs = generateAutoInputs(beatmap, { cursor });
        expectPerfect(beatmap, inputs, {}, maxCombo);
        expectWithinBounds(beatmap, inputs, cursor);
      }
    },
  );

  it.each(maxCombos)(
    '%s: DT 1.5 and 2.0: perfect, within the bounds, no foresight in beatmap time',
    (version, maxCombo) => {
      const beatmap = byVersion.get(version)!;
      for (const dtRate of [1.5, 2]) {
        for (const cursor of [
          { style: 'natural' },
          { style: 'natural', ...ALL_ONE },
          { style: 'natural', ...ALL_ZERO },
        ] as const) {
          const inputs = generateAutoInputs(beatmap, { cursor, mods: ['DT'], dtRate });
          expectPerfect(beatmap, inputs, { mods: ['DT'], dtRate }, maxCombo);
          expectWithinBounds(beatmap, inputs, cursor, { clockRate: dtRate });
        }
      }
    },
  );

  it.each(maxCombos)(
    '%s: the wander only acts while waiting for an object to appear',
    (version) => {
      const beatmap = byVersion.get(version)!;
      // Each wait up to the object after the one waited for (the cursor sets
      // off from wherever the wander has it, which shapes the way into that
      // object and its velocity there), and the rest after the last object.
      const objects = beatmap.hitObjects;
      const waits = naturalWaits(beatmap, 0.5, 120, Number.POSITIVE_INFINITY).map(
        ([from, to]): [number, number] => [
          from,
          objects.find((object) => object.time > to)?.time ?? Number.POSITIVE_INFINITY,
        ],
      );
      const last = objects[objects.length - 1]!;
      waits.push([last.time, Number.POSITIVE_INFINITY]);
      const waiting = (time: number): boolean =>
        waits.some(([from, to]) => time > from && time <= to);
      const still = moves(generateAutoInputs(beatmap, { cursor: { style: 'natural', wander: 0 } }));
      for (const wander of [0.5, 1]) {
        const moving = moves(generateAutoInputs(beatmap, { cursor: { style: 'natural', wander } }));
        expect(moving.map((m) => m.time)).toEqual(still.map((m) => m.time));
        let changed = 0;
        moving.forEach((m, k) => {
          const before = still[k]!;
          if (m.x === before.x && m.y === before.y) return;
          changed++;
          expect(waiting(m.time), `${wander}: moved at ${m.time}`).toBe(true);
        });
        // Slow and smooth: within the rests the wander's own speed (its offset
        // from the path without it) stays low: at most 0.7 of 0.6 radii at
        // 0.7 Hz, plus the fade over 150 ms, about 0.25 px/ms.
        let peak = 0;
        for (let k = 1; k < moving.length; k++) {
          if (!waiting(moving[k]!.time) || !waiting(moving[k - 1]!.time)) continue;
          const dt = moving[k]!.time - moving[k - 1]!.time;
          const dx = moving[k]!.x - still[k]!.x - (moving[k - 1]!.x - still[k - 1]!.x);
          const dy = moving[k]!.y - still[k]!.y - (moving[k - 1]!.y - still[k - 1]!.y);
          peak = Math.max(peak, Math.hypot(dx, dy) / dt);
        }
        expect(peak, `${wander}: wander speed`).toBeLessThan(0.25);
        if (waits.length > 0) expect(changed).toBeGreaterThan(0);
      }
    },
  );

  it.each(maxCombos)(
    '%s: blind to objects before they appear (moving or removing one changes nothing before)',
    (version) => {
      const beatmap = byVersion.get(version)!;
      const objects = beatmap.hitObjects;
      const preempt = beatmap.difficulty.preempt;
      const settings: AutoOptions[] = [
        { cursor: { style: 'natural' } },
        { cursor: { style: 'natural', ...ALL_ONE } },
        { cursor: { style: 'natural' }, mods: ['DT'], dtRate: 1.5 },
        { cursor: { style: 'natural', seed: 5, ...ALL_ZERO } },
      ];
      // Objects that appear after the one before is done with (where the
      // cursor waits), and ones spread over the map.
      const waits = objects
        .map((_, k) => k)
        .filter((k) => k > 0 && objects[k]!.time - preempt + 120 > objects[k - 1]!.endTime);
      const picks = new Set<number>([
        ...waits.filter((_, k) => k % Math.max(1, Math.floor(waits.length / 2)) === 0).slice(0, 2),
        Math.floor(objects.length * 0.4),
        Math.floor(objects.length * 0.8),
      ]);
      let compared = 0;
      for (const options of settings) {
        for (const index of picks) compared += expectBlindTo(beatmap, options, index);
      }
      expect(compared).toBeGreaterThan(1000);
    },
  );

  it.each(maxCombos)(
    '%s: generateAutoInputsFrom gives exactly the inputs after the time',
    (version) => {
      const beatmap = byVersion.get(version)!;
      const end = beatmap.hitObjects[beatmap.hitObjects.length - 1]!.endTime;
      const settings: AutoOptions[] = [
        { cursor: { style: 'natural' } },
        { cursor: { style: 'lazer' } },
        { cursor: { style: 'dancer' } },
        { cursor: { style: 'natural', ...ALL_ONE } },
        { cursor: { style: 'natural' }, mods: ['DT'] },
      ];
      for (const options of settings) {
        const full = generateAutoInputs(beatmap, options);
        for (const from of [
          -1,
          end * 0.2,
          end * 0.31,
          end * 0.5,
          end * 0.61,
          end * 0.95,
          end + 5000,
        ]) {
          expect(generateAutoInputsFrom(beatmap, options, from)).toEqual(
            full.filter((input) => input.time > from),
          );
        }
      }
    },
  );

  it.each(maxCombos)('%s: the same for the same seed, different for another', (version) => {
    const beatmap = byVersion.get(version)!;
    const cursor = { style: 'natural' } as const;
    const a = generateAutoInputs(beatmap, { cursor });
    expect(generateAutoInputs(beatmap, { cursor })).toEqual(a);
    expect(generateAutoInputs(beatmap, { cursor: { ...cursor, seed: 2 } })).not.toEqual(a);
  });

  it.each(maxCombos)('%s: a part computed alone matches the whole map', (version) => {
    const beatmap = byVersion.get(version)!;
    const objects = beatmap.hitObjects;
    for (const cursor of [{ style: 'natural' }, { style: 'natural', ...ALL_ONE }] as const) {
      const whole = moves(generateAutoInputs(beatmap, { cursor }));
      for (const u of [0.15, 0.35, 0.55, 0.75]) {
        const from = objects[Math.floor(objects.length * u)]!.time;
        const to = from + 6000;
        const { inputs, first, last } = segmentInputs(beatmap, from, to, cursor);
        const part = moves(inputs);
        let worst = 0;
        let compared = 0;
        for (let time = Math.max(from, first); time <= Math.min(to, last); time += 8) {
          compared++;
          const p = cursorAt(part, time);
          const q = cursorAt(whole, time);
          worst = Math.max(worst, Math.hypot(p.x - q.x, p.y - q.y));
        }
        expect(compared, `${from}..${to}`).toBeGreaterThan(20);
        expect(worst, `${from}..${to}`).toBeLessThan(0.5);
      }
    }
  });
}

const DIFFICULTIES: [string, number][] = [
  ['Normal', 656],
  ["MapperA's Hard", 985],
  ["MapperB's Insane", 1242],
  ["MapperD's Special", 1658],
  ["MapperC's DiffC", 1714],
  ['DiffD', 1925],
];

async function loadLocalOsz(): Promise<Map<string, ProcessedBeatmap>> {
  const result = new Map<string, ProcessedBeatmap>();
  const files = await readZipTextEntries(REAL_MAP_OSZ!, (name) => name.endsWith('.osu'));
  for (const text of files.values()) {
    const parsed = parseBeatmap(text);
    result.set(parsed.metadata.version, processBeatmap(parsed));
  }
  return result;
}

describeWithRealMap('Auto cursor styles on local real map (local data)', () => {
  const byVersion = new Map<string, ProcessedBeatmap>();
  beforeAll(async () => {
    for (const [version, beatmap] of await loadLocalOsz()) byVersion.set(version, beatmap);
  });

  it.each(DIFFICULTIES)(
    '%s: every style, all 300s and full combo, within the bounds',
    (version, maxCombo) => {
      const beatmap = byVersion.get(version)!;
      for (const style of ['lazer', 'dancer', 'natural'] as const) {
        const inputs = generateAutoInputs(beatmap, { cursor: { style } });
        expectPerfect(beatmap, inputs, {}, maxCombo);
        expectWithinBounds(beatmap, inputs, { style });
      }
    },
  );
});

describeWithRealMap("Auto cursor 'natural' on local real map (local data)", () => {
  naturalOnRealMaps(loadLocalOsz, DIFFICULTIES);
});

/**
 * Extra Artist - Extra Map (beatmapset 0000000), the map the natural style's
 * motion measures were first taken on. Optional: the suite runs when an
 * `.osz` whose name contains "second local real map" is in the local data folder,
 * and is skipped otherwise (also with `ORD_REQUIRE_LOCAL_DATA=1`).
 */
const EXTRA_MAP_OSZ = findLocalFile('.osz', 'second local real map');
// Max combo reported by rosu-pp-js for each difficulty.
const EXTRA_MAP_DIFFICULTIES: [string, number][] = [
  ['DiffH', 2391],
  ["MapperE's DiffE", 2064],
  ['DiffF', 1703],
  ['DiffG', 2103],
];

(EXTRA_MAP_OSZ ? describe : describe.skip)(
  "Auto cursor 'natural' on second local real map (optional local data)",
  () => {
    naturalOnRealMaps(async () => {
      const result = new Map<string, ProcessedBeatmap>();
      const files = await readZipTextEntries(EXTRA_MAP_OSZ!, (name) => name.endsWith('.osu'));
      for (const text of files.values()) {
        const parsed = parseBeatmap(text);
        result.set(parsed.metadata.version, processBeatmap(parsed));
      }
      return result;
    }, EXTRA_MAP_DIFFICULTIES);
  },
);
