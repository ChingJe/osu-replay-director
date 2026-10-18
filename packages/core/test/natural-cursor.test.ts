import { describe, expect, it } from 'vitest';
import type { AutoCursorOptions } from '../src/auto/auto-cursor.ts';
import { generateAutoInputs } from '../src/auto/auto.ts';
import { playInputs, sliderLastPoint } from '../src/game/playback.ts';
import type { AutoOptions } from '../src/auto/auto.ts';
import { createGame } from '../src/game/game.ts';
import type { CursorMoveInput, SpinnerState } from '../src/game/types.ts';
import { sliderBallPositionAt } from '../src/objects/slider.ts';
import type { ProcessedBeatmap } from '../src/objects/types.ts';
import { checkFollow } from '../src/auto/natural-cursor.ts';
import type { NaturalObject, NaturalRun } from '../src/auto/natural-cursor.ts';
import {
  NATURAL_SPIN_MAX,
  NATURAL_SPIN_SPEED,
  naturalSpinSpeed,
} from '../src/auto/natural/spinner.ts';
import { makeMap } from './game-helpers.ts';
import { measureAuto } from './auto-measure.ts';
import {
  FOLLOW_LIMIT,
  DRIFT_PX,
  moves,
  pressPositions,
  cursorAt,
  expectPerfect,
  expectWithinBounds,
  wanderRange,
  naturalLeave,
  expectBlindTo,
  standsStill,
  SYNTHETIC,
  ALL_ZERO,
  ALL_ONE,
  STYLES,
  sweptAngle,
} from './auto-cursor-checks.ts';

// Auto cursor style 'natural' on synthetic maps.

describe("Auto cursor 'natural' (synthetic map)", () => {
  const { beatmap } = SYNTHETIC;
  const spinners = beatmap.hitObjects.filter((object) => object.kind === 'spinner');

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
