import { describe, expect, it } from 'vitest';
import type { AutoCursorOptions } from '../src/auto/auto-cursor.ts';
import { generateAutoInputs } from '../src/auto/auto.ts';
import {
  NATURAL_TUNING_DEFAULTS,
  NATURAL_TUNING_RANGES,
  normalizeNaturalTuning,
} from '../src/auto/natural/tuning.ts';
import type { NaturalTuning, NaturalTuningScalar } from '../src/auto/natural/tuning.ts';
import { hitVelocity } from '../src/auto/natural/flow.ts';
import { len } from '../src/auto/natural/geometry.ts';
import { naturalStyle, tunedStyle } from '../src/auto/natural/style.ts';
import type { GameInput } from '../src/game/types.ts';
import type { ProcessedBeatmap } from '../src/objects/types.ts';
import { makeMap } from './game-helpers.ts';
import { beforeAppearing, outsidePlayfield, pressesOf } from './auto-measure.ts';
import { applied } from './mods.ts';
import { EDGE_MARGIN } from '../src/auto/natural/area.ts';
import {
  cursorAt,
  expectPerfect,
  expectWithinBounds,
  moves,
  tuningAtEnd,
} from './auto-cursor-checks.ts';

// The natural cursor's tuning: its ranges, presets, and what each field does.

const SCALARS = Object.keys(NATURAL_TUNING_RANGES).filter(
  (key): key is NaturalTuningScalar => key !== 'kindBias',
);

const tuned = (fields: Partial<NaturalTuning>): NaturalTuning =>
  normalizeNaturalTuning({ ...NATURAL_TUNING_DEFAULTS, ...fields });

describe('normalizeNaturalTuning', () => {
  it('fills in the defaults for anything that is not a tuning', () => {
    for (const value of [undefined, null, 3, 'loose', [], {}]) {
      expect(normalizeNaturalTuning(value)).toEqual(NATURAL_TUNING_DEFAULTS);
    }
  });

  it('clamps every field to its range and ignores what is not a finite number', () => {
    for (const key of SCALARS) {
      const [lo, hi] = NATURAL_TUNING_RANGES[key];
      expect(normalizeNaturalTuning({ [key]: -1e9 })[key], key).toBe(lo);
      expect(normalizeNaturalTuning({ [key]: 1e9 })[key], key).toBe(hi);
      expect(normalizeNaturalTuning({ [key]: (lo + hi) / 2 })[key], key).toBe((lo + hi) / 2);
      for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, '1', null]) {
        expect(normalizeNaturalTuning({ [key]: bad })[key], key).toBe(NATURAL_TUNING_DEFAULTS[key]);
      }
    }
    expect(normalizeNaturalTuning({ kindBias: [0, 100, Number.NaN] }).kindBias).toEqual([
      0.1, 5, 1, 1,
    ]);
    expect(normalizeNaturalTuning({ kindBias: 2 }).kindBias).toEqual([1, 1, 1, 1]);
    expect(normalizeNaturalTuning({ flow: 3 })).toEqual(NATURAL_TUNING_DEFAULTS);
  });

  it('keeps every default inside its range', () => {
    expect(normalizeNaturalTuning(NATURAL_TUNING_DEFAULTS)).toEqual(NATURAL_TUNING_DEFAULTS);
  });
});

describe("the tuning's factors on a seed's style", () => {
  it('leaves the style as it is at the defaults', () => {
    for (const seed of [1, 2, 99]) {
      expect(tunedStyle(naturalStyle(seed), NATURAL_TUNING_DEFAULTS)).toEqual(naturalStyle(seed));
    }
  });

  it('scales the habits the fields stand for, and tilts the kinds of wait', () => {
    const style = naturalStyle(3);
    const t = tuned({
      followSlack: 1.5,
      scatter: 0.5,
      waitActivity: 2,
      restMotion: 0,
      restlessRange: 1.8,
      kindBias: [0.5, 1, 1, 2],
    });
    const result = tunedStyle(style, t);
    expect(result.slack).toBeCloseTo(style.slack * 1.5, 12);
    expect(result.aimScale).toBeCloseTo(style.aimScale * 0.5, 12);
    expect(result.activity).toBeCloseTo(style.activity * 2, 12);
    expect(result.drift).toBe(0);
    expect(result.restSize).toBeCloseTo(style.restSize * 1.8, 12);
    const shift = result.waitBias.map((bias, k) => bias - style.waitBias[k]!);
    // More activity: restless waits more likely, still ones less.
    expect(shift[0]).toBeCloseTo(Math.log(0.5) - 0.7 * Math.log(2), 12);
    expect(shift[1]).toBeCloseTo(0, 12);
    expect(shift[2]).toBeCloseTo(0, 12);
    expect(shift[3]).toBeCloseTo(Math.log(2) + 0.7 * Math.log(2), 12);
  });
});

describe("a jump's velocity at its hit", () => {
  const R = 36;
  const at = (seed: number, tuning: NaturalTuning) =>
    hitVelocity(
      { seed, rate: 1, style: naturalStyle(seed), tuning: tuning, run: { radius: R } },
      { d: [5 * R, 0], dt: 200 },
      { d: [0, 5 * R], dt: 200 },
      7,
    );

  it('leaves faster by `departSpeed` and arrives at `arriveSpeed` of the default share', () => {
    for (const seed of [1, 2, 3]) {
      const base = at(seed, NATURAL_TUNING_DEFAULTS);
      const fast = at(seed, tuned({ departSpeed: 1.4 }));
      expect(len(fast.leave) / len(base.leave)).toBeCloseTo(1.4, 9);
      // The arrival keeps its own speed.
      expect(len(fast.arrive) / len(base.arrive)).toBeCloseTo(1, 9);
      const slow = at(seed, tuned({ arriveSpeed: 0.5 }));
      expect(len(slow.arrive) / len(base.arrive)).toBeCloseTo(0.5, 9);
      expect(len(slow.leave) / len(base.leave)).toBeCloseTo(1, 9);
      // Never arriving faster than it leaves.
      const most = at(seed, tuned({ arriveSpeed: 1.6, departSpeed: 0.5 }));
      expect(len(most.arrive)).toBeLessThanOrEqual(len(most.leave) + 1e-9);
    }
  });

  it('leaves more widely with a wider departure spread', () => {
    const spread = (tuning: NaturalTuning): number => {
      const angles = Array.from({ length: 60 }, (_, k) => {
        const { leave } = at(k + 1, tuning);
        return Math.atan2(leave[0], leave[1]);
      });
      const mean = angles.reduce((s, a) => s + a, 0) / angles.length;
      return Math.sqrt(angles.reduce((s, a) => s + (a - mean) ** 2, 0) / angles.length);
    };
    expect(spread(tuned({ departureSpread: 2.5 }))).toBeGreaterThan(
      1.5 * spread(tuned({ departureSpread: 0.3 })),
    );
  });
});

/** Jumps 150 ms apart, waits by a near object and before far ones, a stream and sliders. */
const MIXED: ProcessedBeatmap = makeMap({
  ar: 9,
  hitObjects: [
    '80,80,1000,1,0',
    '420,90,1150,1,0',
    '100,300,1300,1,0',
    '420,300,1450,1,0',
    // A near object after a long wait, then a far one.
    '400,280,3000,1,0',
    '90,90,5000,1,0',
    // A stream.
    ...Array.from(
      { length: 10 },
      (_, k) => `${120 + k * 22},${200 + (k % 2) * 18},${5600 + k * 90},1,0`,
    ),
    '100,200,6800,2,0,L|380:240,1,280',
    '200,300,8200,2,0,P|260:240|320:300,2,140',
    '400,100,9800,1,0',
  ],
});

const play = (map: ProcessedBeatmap, cursor: AutoCursorOptions): GameInput[] =>
  generateAutoInputs(map, { cursor });

describe('the tuning in the generator', () => {
  it('is the defaults when left out, empty or given as the defaults', () => {
    const reference = play(MIXED, { style: 'natural', seed: 5 });
    expect(play(MIXED, { style: 'natural', seed: 5, tuning: {} })).toEqual(reference);
    expect(play(MIXED, { style: 'natural', seed: 5, tuning: NATURAL_TUNING_DEFAULTS })).toEqual(
      reference,
    );
  });

  it('only moves the cursor otherwise: the presses keep their times and keys', () => {
    const keysOf = (inputs: GameInput[]) =>
      inputs.filter((input) => input.type !== 'move').map((input) => JSON.stringify(input));
    const reference = keysOf(play(MIXED, { style: 'natural', seed: 2 }));
    for (const tuning of [tuningAtEnd(0), tuningAtEnd(1), tuned({ jumpArc: 1, scatter: 1.5 })]) {
      expect(keysOf(play(MIXED, { style: 'natural', seed: 2, tuning }))).toEqual(reference);
    }
  });

  it('changes the motion with every field, and keeps all 300s within the bounds', () => {
    const base = play(MIXED, { style: 'natural', seed: 3 });
    const changes: [string, Partial<NaturalTuning>][] = [
      ...SCALARS.flatMap((key): [string, Partial<NaturalTuning>][] => {
        const [lo, hi] = NATURAL_TUNING_RANGES[key];
        return [
          [`${key} ${lo}`, { [key]: lo }],
          [`${key} ${hi}`, { [key]: hi }],
        ];
      }),
      ...[0, 1, 2, 3].map((k): [string, Partial<NaturalTuning>] => {
        const kindBias = [0.1, 0.1, 0.1, 0.1] as [number, number, number, number];
        kindBias[k] = 5;
        return [`kind ${k}`, { kindBias }];
      }),
    ];
    for (const [label, fields] of changes) {
      // An end that is the default changes nothing.
      const defaults = JSON.stringify(normalizeNaturalTuning(NATURAL_TUNING_DEFAULTS));
      if (JSON.stringify(tuned(fields)) === defaults) continue;
      const cursor: AutoCursorOptions = { style: 'natural', seed: 3, tuning: fields };
      const inputs = play(MIXED, cursor);
      expect(inputs, label).not.toEqual(base);
      expectPerfect(MIXED, inputs);
      expectWithinBounds(MIXED, inputs, cursor);
    }
  });

  it('gets further towards an object before it appears with a higher cap, never past it', () => {
    const map = makeMap({
      ar: 9,
      hitObjects: ['50,50,1000,1,0', '450,330,4000,1,0', '60,60,6000,1,0', '440,320,9000,1,0'],
    });
    const median = (progressCap: number): number => {
      const all: number[] = [];
      for (let seed = 1; seed <= 12; seed++) {
        const inputs = play(map, { style: 'natural', seed, tuning: { progressCap } });
        const measured = beforeAppearing(map, inputs);
        expect(measured.maxProgress).toBeLessThanOrEqual(progressCap + 0.05);
        all.push(...measured.progress);
      }
      return all.sort((a, b) => a - b)[Math.floor(all.length / 2)]!;
    };
    expect(median(0.95)).toBeGreaterThan(median(0.3) + 0.05);
  });

  it('wanders further from a near object only when allowed', () => {
    // The second object is right by the first, 2.5 s later.
    const map = makeMap({
      hitObjects: ['250,200,1000,1,0', '270,200,3500,1,0', '100,100,4500,1,0'],
    });
    const farthest = (nearAway: number): number => {
      let most = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const list = moves(play(map, { style: 'natural', seed, tuning: { nearAway } }));
        for (const move of list) {
          if (move.time > 1100 && move.time < 3300) {
            most = Math.max(most, Math.hypot(move.x - 270, move.y - 200));
          }
        }
      }
      return most / map.difficulty.radius;
    };
    const none = farthest(0);
    const away = farthest(3);
    expect(away).toBeGreaterThan(none + 0.5);
    // Within where it was left plus the allowance (and the tremor).
    expect(away).toBeLessThan(20 / map.difficulty.radius + 3 + 0.3);
  });

  it('bows jumps with `jumpArc`, keeping where and when they are pressed', () => {
    const map = makeMap({
      hitObjects: Array.from(
        { length: 12 },
        (_, k) => `${k % 2 ? 420 : 90},${100 + ((k * 37) % 180)},${1000 + k * 180},1,0`,
      ),
    });
    /** The largest distance (share of the jump) of the cursor halfway through a jump from the straight line. */
    const bows = (jumpArc: number): number[] => {
      const inputs = play(map, { style: 'natural', seed: 8, tuning: { jumpArc } });
      const list = moves(inputs);
      const presses = pressesOf(inputs);
      return presses.slice(1).map((press, k) => {
        const a = presses[k]!.cursor;
        const b = press.cursor;
        const mid = cursorAt(list, (presses[k]!.input.time + press.input.time) / 2);
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        return Math.abs((b.x - a.x) * (a.y - mid.y) - (a.x - mid.x) * (b.y - a.y)) / d / d;
      });
    };
    const straight = bows(0);
    const bowed = bows(1.5);
    const mean = (values: number[]) => values.reduce((s, v) => s + v, 0) / values.length;
    expect(mean(bowed)).toBeGreaterThan(mean(straight) + 0.02);
    const pressed = (jumpArc: number) =>
      pressesOf(play(map, { style: 'natural', seed: 8, tuning: { jumpArc } })).map((press) => [
        press.input.time,
        press.cursor.x,
        press.cursor.y,
      ]);
    expect(pressed(1.5)).toEqual(pressed(0));
  });

  it('keeps arcs within the edge margin all along a jump, never further off than without them', () => {
    // Fast jumps along and across the edges (their ends overshoot a little anyway).
    const patterns: [number, number][][] = [
      [
        [20, 20],
        [490, 20],
        [490, 360],
        [20, 360],
      ],
      [
        [2, 2],
        [510, 382],
        [2, 382],
        [510, 2],
      ],
    ];
    const most = tuned({ jumpArc: 1.5, departureSpread: 2.5, departSpeed: 1.4, arriveSpeed: 1.6 });
    const straight = { ...most, jumpArc: 0 };
    for (const pattern of patterns) {
      for (const gap of [120, 160, 220]) {
        for (const cs of [2, 7]) {
          for (const mods of [[], ['HR'], ['DT']]) {
            const map = makeMap(
              {
                cs,
                hitObjects: Array.from({ length: 16 }, (_, k) => {
                  const [x, y] = pattern[k % pattern.length]!;
                  return `${x},${y},${1000 + k * gap},1,0`;
                }),
              },
              applied(...mods),
            );
            for (const seed of [1, 2, 3]) {
              const play = (tuning: NaturalTuning) =>
                outsidePlayfield(
                  map,
                  generateAutoInputs(map, {
                    cursor: { style: 'natural', seed, tuning },
                    mods: applied(...mods),
                  }),
                );
              const label = `${JSON.stringify(pattern[0])} ${gap} cs${cs} ${mods} seed ${seed}`;
              // A few px for the wobble, which follows the path's direction.
              expect(play(most), label).toBeLessThanOrEqual(
                Math.max(play(straight), EDGE_MARGIN) + 3,
              );
            }
          }
        }
      }
    }
  });

  it('adds no arc where a jump turns back: a back-and-forth run keeps its cusps', () => {
    const map = makeMap({
      hitObjects: Array.from(
        { length: 12 },
        (_, k) => `${k % 2 ? 400 : 100},192,${1000 + k * 180},1,0`,
      ),
    });
    for (const seed of [1, 2, 3, 4]) {
      expect(play(map, { style: 'natural', seed, tuning: { jumpArc: 1.5 } })).toEqual(
        play(map, { style: 'natural', seed }),
      );
    }
  });
});
