import { describe, expect, it } from 'vitest';
import type { AutoCursorOptions } from '../src/auto/auto-cursor.ts';
import { generateAutoInputs } from '../src/auto/auto.ts';
import { AUTO_SOURCES } from '../src/game/types.ts';
import { sliderLastPoint } from '../src/game/playback.ts';
import { playInputs } from './play-inputs.ts';
import { createGame } from '../src/game/game.ts';
import type { GameInput, SpinnerState } from '../src/game/types.ts';
import { sliderBallPositionAt } from '../src/objects/slider.ts';
import type { ProcessedBeatmap, Slider } from '../src/objects/types.ts';
import { parseBeatmap } from '../src/beatmap/parser.ts';
import { processBeatmap } from '../src/objects/process.ts';
import { createRules } from '../src/rules/create.ts';
import { osuFile } from '../../../test-support/osu-file.ts';
import { hitWindows } from '../src/rules/stable/judgement.ts';
import {
  NATURAL_SPIN_MAX,
  NATURAL_SPIN_SPEED,
  naturalSpinSpeed,
  spinPiece,
  spinStyle,
} from '../src/auto/natural/spinner.ts';
import { P_SPIN, gauss } from '../src/auto/natural/random.ts';
import type { NaturalObject } from '../src/auto/natural/types.ts';
import { makeMap } from './game-helpers.ts';
import { beforeAppearing, outsidePlayfield, pressesOf } from './auto-measure.ts';
import {
  PROGRESS_BEFORE_APPEARING,
  moves,
  cursorAt,
  expectPerfect,
  expectWithinBounds,
  pressPositions,
  standsStill,
  SYNTHETIC,
  STYLES,
  sweptAngle,
} from './auto-cursor-checks.ts';
import { applied, dt } from './mods.ts';

// Auto cursor style 'natural' on synthetic maps.

const NATURAL = STYLES.filter((options) => options.style === 'natural');

/** Circles `gap` ms apart on a zigzag. */
function stream(count: number, gap: number, od = 8): ProcessedBeatmap {
  return makeMap({
    od,
    hitObjects: Array.from(
      { length: count },
      (_, k) => `${80 + ((k * 23) % 350)},${100 + (k % 2) * 120},${1000 + k * gap},1,0`,
    ),
  });
}

/** The press time minus the object's time, per object. */
function errors(map: ProcessedBeatmap, inputs: readonly GameInput[]): number[] {
  return pressesOf(inputs).map((press, k) => press.input.time - map.hitObjects[k]!.time);
}

/** The key (0 or 1) of each press. */
function keysOf(inputs: readonly GameInput[]): number[] {
  return pressesOf(inputs).map((press) => AUTO_SOURCES.indexOf(press.input.source));
}

describe("Auto cursor 'natural' (synthetic map)", () => {
  const { beatmap } = SYNTHETIC;
  const spinners = beatmap.hitObjects.filter((object) => object.kind === 'spinner');

  it('spins one way per seed at a human speed and clears every spinner', () => {
    const directions = new Set<boolean>();
    for (let seed = 1; seed <= 12; seed++) {
      const cursor: AutoCursorOptions = { style: 'natural', seed };
      const inputs = generateAutoInputs(beatmap, { cursor });
      expectPerfect(beatmap, inputs);
      const list = moves(inputs);
      const style = spinStyle(seed);
      directions.add(style.ccw);
      for (const spinner of spinners) {
        const swept = sweptAngle(list, spinner.stackedPosition, spinner.time, spinner.endTime);
        // Clockwise on screen is a growing angle (y points down).
        expect(swept < 0, `seed ${seed}`).toBe(style.ccw);
        const rpm = (Math.abs(swept) / (2 * Math.PI)) * (60000 / (spinner.endTime - spinner.time));
        expect(rpm).toBeGreaterThan(260);
        expect(rpm).toBeLessThan(500);
      }
      const game = createGame(beatmap);
      playInputs(game, inputs);
      for (const spinner of spinners) {
        const state = game.objects[spinner.index] as SpinnerState;
        expect(state.spins).toBeGreaterThanOrEqual(state.requiredSpins);
      }
    }
    // Both ways occur across seeds.
    expect(directions.size).toBe(2);
  });

  it("draws a seed's spinning speed, radius and direction independently", () => {
    const rows = Array.from({ length: 8000 }, (_, k) => spinStyle(k + 1));
    const mean = (values: number[]): number =>
      values.reduce((sum, value) => sum + value, 0) / values.length;
    const correlation = (a: number[], b: number[]): number => {
      const ma = mean(a);
      const mb = mean(b);
      let ab = 0;
      let aa = 0;
      let bb = 0;
      a.forEach((value, k) => {
        ab += (value - ma) * (b[k]! - mb);
        aa += (value - ma) ** 2;
        bb += (b[k]! - mb) ** 2;
      });
      return ab / Math.sqrt(aa * bb);
    };
    const speeds = rows.map((row) => row.speed);
    const radii = rows.map((row) => row.radius);
    const ccw = rows.map((row) => (row.ccw ? 1 : 0));
    expect(Math.abs(correlation(speeds, radii))).toBeLessThan(0.05);
    // Not only linearly: middle and extreme radii spin alike.
    const middle = rows.filter((row) => Math.abs(row.radius - 47.5) < 5).map((row) => row.speed);
    const extreme = rows.filter((row) => Math.abs(row.radius - 47.5) > 20).map((row) => row.speed);
    expect(Math.abs(mean(middle) - mean(extreme)) / NATURAL_SPIN_SPEED).toBeLessThan(0.02);
    expect(Math.abs(correlation(speeds, ccw))).toBeLessThan(0.05);
    expect(Math.abs(correlation(radii, ccw))).toBeLessThan(0.05);
  });

  it('spins faster when a spinner needs it (short spinners at OD 10)', () => {
    // 1500 ms at OD 10: 11 half rotations, 300 at 12.
    expect(naturalSpinSpeed(1500, 1, 12)).toEqual({ speed: NATURAL_SPIN_SPEED, steady: false });
    // 200 ms: 1 half rotation, 300 at 2.
    expect(naturalSpinSpeed(200, 1, 2).speed).toBeGreaterThan(NATURAL_SPIN_SPEED);
    expect(naturalSpinSpeed(200, 1, 2).speed).toBeLessThan(0.05);
    expect(naturalSpinSpeed(200, 1, 2).steady).toBe(true);
    // More than the game can count in time: the fastest.
    expect(naturalSpinSpeed(150, 1, 2)).toEqual({ speed: NATURAL_SPIN_MAX, steady: true });
    // A slow seed's speed is raised where it might not give the rotations.
    expect(naturalSpinSpeed(1500, 1, 12, 0.025).speed).toBeGreaterThan(0.025);
    expect(naturalSpinSpeed(1500, 1, 5, 0.025)).toEqual({ speed: 0.025, steady: false });
    // The seed's own speed may be enough only when spun steadily: then it
    // is kept, but spun steadily too.
    let steadyOwn = 0;
    for (let duration = 100; duration <= 4000; duration += 5) {
      for (let halfSpins = 2; halfSpins <= 30; halfSpins++) {
        const own = 0.045;
        const choice = naturalSpinSpeed(duration, 1, halfSpins, own);
        if (choice.speed === own && choice.steady) steadyOwn++;
        expect(choice.speed).toBeGreaterThanOrEqual(own);
      }
    }
    expect(steadyOwn).toBeGreaterThan(0);
  });

  it('spins steadily when the speed choice counts on it, with no slow start or wave', () => {
    /** Real ms of each full turn about the spinner's centre (the cursor circles it). */
    const turns = (ob: NaturalObject, seed: number): number[] => {
      const { piece } = spinPiece(ob, seed, null, 1);
      const out: number[] = [];
      let last = ob.t;
      let total = 0;
      let [x0, y0] = piece.at(ob.t);
      for (let t = ob.t + 0.5; t <= ob.end; t += 0.5) {
        const [x1, y1] = piece.at(t);
        const a0 = Math.atan2(y0 - ob.y, x0 - ob.x);
        const a1 = Math.atan2(y1 - ob.y, x1 - ob.x);
        const before = Math.floor(Math.abs(total) / (2 * Math.PI));
        total += Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
        if (Math.floor(Math.abs(total) / (2 * Math.PI)) > before) {
          out.push(t - last);
          last = t;
        }
        [x0, y0] = [x1, y1];
      }
      return out;
    };
    let checked = 0;
    for (let seed = 1; seed <= 40 && checked < 3; seed++) {
      for (let duration = 1500; duration <= 4000 && checked < 3; duration += 50) {
        for (let halfSpins = 10; halfSpins <= 40; halfSpins++) {
          const ob: NaturalObject = {
            kind: 'spinner',
            index: 3,
            t: 1000,
            end: 1000 + duration,
            x: 256,
            y: 192,
            ex: 256,
            ey: 192,
            last: 1000 + duration,
            checks: [],
            slides: 1,
            appear: 500,
            halfSpins,
          };
          // Only where the spinner's own speed (as spinPiece draws it) is
          // kept but spun steadily: the case the choice alone decides.
          const z = gauss(seed, ob.index, P_SPIN, 0);
          const own = spinStyle(seed).speed * Math.min(1.07, Math.max(0.93, 1 + 0.04 * z));
          const choice = naturalSpinSpeed(duration, 1, halfSpins, own);
          if (!choice.steady || choice.speed !== own) continue;
          const times = turns(ob, seed);
          if (times.length < 6) continue;
          // Whole turns only (the last is cut short by the end); the first
          // apart, which a slow start would lengthen (by about 4 %; steady,
          // about 1 %). The rest hardly vary (spun steadily, the circle does
          // not drift either); with the speed's wave, by 13 %.
          const [first, ...rest] = times.slice(0, -1) as [number, ...number[]];
          const middle = [...rest].sort((a, b) => a - b)[rest.length >> 1]!;
          const label = `seed ${seed}, ${duration} ms`;
          expect(first / middle, label).toBeLessThan(1.025);
          expect(Math.max(...rest) / Math.min(...rest), label).toBeLessThan(1.06);
          checked++;
          break;
        }
      }
    }
    expect(checked).toBe(3);
  });

  it('spins a spinner that needs the speed on a circle about its centre', () => {
    // A small circle wandering off the centre turns unevenly about it: a
    // 280 ms spinner at OD 10 then lost a half rotation.
    let steady = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const ob: NaturalObject = {
        kind: 'spinner',
        index: 9,
        t: 1756,
        end: 2035,
        x: 256,
        y: 192,
        ex: 256,
        ey: 192,
        last: 2035,
        checks: [],
        slides: 1,
        appear: 1300,
        halfSpins: 3,
      };
      const z = gauss(seed, ob.index, P_SPIN, 0);
      const own = spinStyle(seed).speed * Math.min(1.07, Math.max(0.93, 1 + 0.04 * z));
      if (!naturalSpinSpeed(ob.end - ob.t, 1, ob.halfSpins, own).steady) continue;
      steady++;
      const { piece } = spinPiece(ob, seed, [388, 42], 1);
      const distances: number[] = [];
      for (let t = ob.t; t <= ob.end; t += 1) {
        const [x, y] = piece.at(t);
        distances.push(Math.hypot(x - ob.x, y - ob.y));
      }
      expect(Math.max(...distances) - Math.min(...distances), `seed ${seed}`).toBeLessThan(0.01);
    }
    expect(steady).toBeGreaterThan(20);
  });

  it('starts spinning off the circles shown, widened only within the playfield', () => {
    // Circles shown all over the middle of the playfield, out to `fill` px,
    // the cursor coming from below: the start widens past them while the
    // whole circle, narrowing back, fits on the playfield.
    const ob: NaturalObject = {
      kind: 'spinner',
      index: 9,
      t: 1756,
      end: 2035,
      x: 256,
      y: 192,
      ex: 256,
      ey: 192,
      last: 2035,
      checks: [],
      slides: 1,
      appear: 1300,
      halfSpins: 3,
    };
    const filled = (fill: number): { p: [number, number]; r: number }[] => {
      const clear: { p: [number, number]; r: number }[] = [];
      for (let r = 0; r <= fill; r += 30) {
        const n = Math.max(1, Math.ceil((2 * Math.PI * r) / 30));
        for (let k = 0; k < n; k++) {
          const a = (k / n) * 2 * Math.PI;
          clear.push({ p: [256 + r * Math.cos(a), 192 + r * Math.sin(a)], r: 20 });
        }
      }
      return clear;
    };
    let widened = 0;
    for (const fill of [90, 120, 150, 180]) {
      const clear = filled(fill);
      for (let seed = 1; seed <= 40; seed++) {
        const { piece } = spinPiece(ob, seed, [256, 380], 1, clear);
        for (let t = ob.t; t <= ob.end; t += 2) {
          const [x, y] = piece.at(t);
          expect(x >= 0 && x <= 512 && y >= 0 && y <= 384, `fill ${fill} seed ${seed}`).toBe(true);
        }
        const [x, y] = piece.at(ob.t);
        const off = clear.every((c) => Math.hypot(x - c.p[0], y - c.p[1]) > c.r);
        // Room enough to widen past circles out to 120 px.
        if (fill <= 120) expect(off, `fill ${fill} seed ${seed}`).toBe(true);
        // Spun steadily (on a circle about the centre), the widening shows alone.
        const z = gauss(seed, ob.index, P_SPIN, 0);
        const own = spinStyle(seed).speed * Math.min(1.07, Math.max(0.93, 1 + 0.04 * z));
        if (!naturalSpinSpeed(ob.end - ob.t, 1, ob.halfSpins, own).steady) continue;
        const distance = (time: number): number => {
          const p = piece.at(ob.t + time);
          return Math.hypot(p[0] - ob.x, p[1] - ob.y);
        };
        if (distance(0) > distance(200) + 1) widened++;
        // No kink where the narrowing ends (150 ms in).
        expect(Math.abs(distance(152) - 2 * distance(150) + distance(148))).toBeLessThan(0.1);
      }
    }
    expect(widened).toBeGreaterThan(20);
  });

  it('gets a 300 from short spinners (200 to 300 ms) at any OD, also under DT and HT', () => {
    const failures: string[] = [];
    for (const mods of [[], applied('DT'), applied('HT')]) {
      const rules = createRules({ client: 'stable', mods });
      for (const od of [0, 4, 7, 10]) {
        for (const duration of [200, 225, 250, 275, 300]) {
          const map = makeMap({
            od,
            hitObjects: [
              '100,100,1000,1,0',
              `256,192,1625,12,0,${1625 + duration}`,
              '50,50,2600,1,0',
            ],
          });
          for (let seed = 1; seed <= 12; seed++) {
            const inputs = generateAutoInputs(map, { cursor: { style: 'natural', seed }, mods });
            const game = createGame(map, { rules });
            playInputs(game, inputs);
            if (game.counts.count300 !== 3) {
              failures.push(`${JSON.stringify(mods)} OD ${od} ${duration} ms seed ${seed}`);
            }
          }
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('is deterministic, and the seed changes it', () => {
    for (const cursor of NATURAL) {
      expect(generateAutoInputs(beatmap, { cursor })).toEqual(
        generateAutoInputs(beatmap, { cursor }),
      );
      expect(generateAutoInputs(beatmap, { cursor: { ...cursor, seed: 77 } })).not.toEqual(
        generateAutoInputs(beatmap, { cursor }),
      );
    }
  });

  it('presses off time like a player, always within three quarters of the 300 window', () => {
    for (const [od, rate] of [
      [8, 1],
      [10, 1],
      [10, 1.5],
      [3, 1],
    ] as const) {
      const map = stream(400, 150, od);
      const mods = rate === 1 ? [] : [dt(rate)];
      const window = hitWindows(map.difficulty.overallDifficulty).hit300;
      const inputs = generateAutoInputs(map, { cursor: { style: 'natural' }, mods });
      expectPerfect(map, inputs, { mods });
      const e = errors(map, inputs);
      for (const error of e) expect(Math.abs(error)).toBeLessThanOrEqual(0.75 * window + 1e-9);
      const mean = e.reduce((a, b) => a + b, 0) / e.length;
      const sd = Math.sqrt(e.reduce((a, b) => a + (b - mean) ** 2, 0) / e.length) / rate;
      // About 8 ms (real time), less where the window is tight.
      expect(sd).toBeGreaterThan(od === 10 && rate > 1 ? 3 : 5);
      expect(sd).toBeLessThan(11);
      // Consecutive errors correlate (players: 0.43).
      let ab = 0;
      let aa = 0;
      for (let k = 1; k < e.length; k++) {
        ab += (e[k]! - mean) * (e[k - 1]! - mean);
        aa += (e[k]! - mean) ** 2;
      }
      expect(ab / aa).toBeGreaterThan(0.25);
      expect(ab / aa).toBeLessThan(0.6);
    }
    // The other styles press on time.
    const map = stream(50, 150);
    for (const style of ['lazer', 'dancer'] as const) {
      expect(errors(map, generateAutoInputs(map, { cursor: { style } }))).toEqual(
        map.hitObjects.map(() => 0),
      );
    }
  });

  it('uses its keys as the key style says', () => {
    const share = (keys: number[]): number => {
      let changes = 0;
      for (let k = 1; k < keys.length; k++) if (keys[k] !== keys[k - 1]) changes++;
      return changes / (keys.length - 1);
    };
    const fast = stream(60, 80);
    const slow = stream(60, 300);
    const middle = stream(60, 175);
    const run = (map: ProcessedBeatmap, cursor: AutoCursorOptions): number => {
      const inputs = generateAutoInputs(map, { cursor });
      expectPerfect(map, inputs);
      return share(keysOf(inputs));
    };
    for (const seed of [1, 2, 3]) {
      expect(run(fast, { style: 'natural', keys: 'alternate', seed })).toBe(1);
      expect(run(slow, { style: 'natural', keys: 'alternate', seed })).toBe(1);
      expect(run(fast, { style: 'natural', keys: 'single', seed })).toBe(1);
      expect(run(slow, { style: 'natural', keys: 'single', seed })).toBe(0);
      expect(run(fast, { style: 'natural', keys: 'hybrid', seed })).toBe(1);
      // Mostly one key at slow rhythms (players: about 30 % alternate).
      expect(run(slow, { style: 'natural', keys: 'hybrid', seed })).toBeLessThan(0.5);
    }
    // At 175 ms the hybrid style decides per run of hits: either way, seeds differ.
    const middles = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) =>
      run(middle, { style: 'natural', keys: 'hybrid', seed }),
    );
    expect(new Set(middles.map((value) => value > 0.5)).size).toBe(2);
  });

  it('holds keys like a player: circles about 75 ms, overlapping in streams; sliders past their end', () => {
    const holds = (map: ProcessedBeatmap, cursor: AutoCursorOptions): number[] => {
      const inputs = generateAutoInputs(map, { cursor });
      const down = new Map<string | number, number>();
      const result: number[] = [];
      for (const input of inputs) {
        if (input.type === 'press') {
          // Never pressed while held.
          expect(down.has(input.source)).toBe(false);
          down.set(input.source, input.time);
        } else if (input.type === 'release') {
          result.push(input.time - down.get(input.source)!);
          down.delete(input.source);
        }
      }
      return result;
    };
    const median = (values: number[]): number =>
      [...values].sort((a, b) => a - b)[values.length >> 1]!;
    const slow = holds(stream(60, 400), { style: 'natural', keys: 'alternate' });
    expect(median(slow)).toBeGreaterThan(60);
    expect(median(slow)).toBeLessThan(110);
    // In a stream a key stays down until just after the other goes down.
    const fast = holds(stream(60, 70), { style: 'natural', keys: 'alternate' });
    expect(median(fast)).toBeGreaterThan(70);
    expect(median(fast)).toBeLessThan(80);
    // A slider is let go after its end, later when there is time.
    const map = makeMap({ hitObjects: ['100,100,1000,2,0,L|400:100,1,300', '100,300,2600,1,0'] });
    const slider = map.hitObjects[0]!;
    const inputs = generateAutoInputs(map, { cursor: { style: 'natural' } });
    expectPerfect(map, inputs);
    const release = inputs.find((input) => input.type === 'release')!;
    expect(release.time - slider.endTime).toBeGreaterThan(20);
    expect(release.time - slider.endTime).toBeLessThan(150);
  });

  it('anticipates an object before it appears only part of the way, roughly, and corrects after', () => {
    // AR 10 (450 ms): long gaps, so objects appear well after the cursor is free.
    let state = 5;
    const next = (): number => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return state / 0x7fffffff;
    };
    const hitObjects: string[] = [];
    for (let k = 0; k < 120; k++) {
      const x = 30 + Math.floor(next() * 450);
      const y = 30 + Math.floor(next() * 320);
      hitObjects.push(`${x},${y},${1000 + k * 1500 + Math.floor(next() * 600)},1,0`);
    }
    const map = makeMap({ ar: 10, hitObjects });
    const progress: number[] = [];
    const angles: number[] = [];
    let most = Number.NEGATIVE_INFINITY;
    for (const seed of [1, 2, 3]) {
      const cursor: AutoCursorOptions = { style: 'natural', seed };
      const inputs = generateAutoInputs(map, { cursor });
      expectPerfect(map, inputs);
      expectWithinBounds(map, inputs, cursor);
      const measured = beforeAppearing(map, inputs);
      progress.push(...measured.progress);
      angles.push(...measured.angles);
      most = Math.max(most, measured.maxProgress);
    }
    progress.sort((a, b) => a - b);
    angles.sort((a, b) => a - b);
    const q = (values: number[], p: number): number => values[Math.floor(p * (values.length - 1))]!;
    // Players: 26 % of the way (median) when the object appears.
    expect(q(progress, 0.5)).toBeGreaterThan(0.15);
    expect(q(progress, 0.5)).toBeLessThan(0.45);
    // Never more of the way than the cap.
    expect(most).toBeLessThanOrEqual(PROGRESS_BEFORE_APPEARING);
    // Roughly: the direction is off (players: 20 degrees, median), not a beeline.
    expect(q(angles, 0.5)).toBeGreaterThan(8);
    expect(q(angles, 0.5)).toBeLessThan(45);
  });

  it('in a long wait, sets off soon and then rests part of the way, as players do', () => {
    // A 10 s wait; at AR 9 the object appears 600 ms before its time.
    // Players (waits of 5 s and more, median): 23 % of the way 300 ms after
    // they are let go, about 30 % at 600 ms, then resting there (39 % when
    // the object appears); not crawling on towards it.
    const map = makeMap({
      ar: 9,
      hitObjects: ['50,50,1000,1,0', '450,330,11000,1,0', '60,60,11400,1,0'],
    });
    const appear = 11000 - map.difficulty.preempt;
    const distance = Math.hypot(400, 280);
    const progressAt = (list: ReturnType<typeof moves>, time: number): number => {
      const at = cursorAt(list, time);
      return 1 - Math.hypot(450 - at.x, 330 - at.y) / distance;
    };
    const median = (values: number[]): number =>
      [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
    const at = new Map<number, number[]>();
    const times = [1300, 1600, 2500, 5000, 7500, appear - 600, appear];
    for (let seed = 1; seed <= 15; seed++) {
      const list = moves(generateAutoInputs(map, { cursor: { style: 'natural', seed } }));
      for (const time of times) at.set(time, [...(at.get(time) ?? []), progressAt(list, time)]);
    }
    const soon = median(at.get(1300)!);
    expect(soon).toBeGreaterThan(0.1);
    expect(soon).toBeLessThan(0.4);
    const resting = times.slice(1).map((time) => median(at.get(time)!));
    for (const value of resting) {
      expect(value).toBeGreaterThan(0.15);
      expect(value).toBeLessThan(0.55);
    }
    // No steady creep towards it through the wait.
    expect(Math.max(...resting) - Math.min(...resting)).toBeLessThan(0.2);
    // Never more than the cap, at any moment.
    const every = [...at.values()].flat();
    expect(Math.max(...every)).toBeLessThanOrEqual(PROGRESS_BEFORE_APPEARING);
  });

  it('rests by an object that is already near before it appears, never moving away from it', () => {
    // AR 10, objects 0.5 to 1.8 radii apart and 1.5 to 2.5 s apart: each
    // appears long after the one before is hit, already near the cursor.
    let state = 11;
    const next = (): number => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return state / 0x7fffffff;
    };
    const R = makeMap({ hitObjects: [] }).difficulty.radius;
    let x = 256;
    let y = 192;
    const hitObjects: string[] = [];
    let time = 1000;
    for (let k = 0; k < 80; k++) {
      const angle = next() * 2 * Math.PI;
      const step = (0.5 + 1.3 * next()) * R;
      x = Math.min(480, Math.max(30, x + Math.cos(angle) * step));
      y = Math.min(350, Math.max(30, y + Math.sin(angle) * step));
      hitObjects.push(`${Math.round(x)},${Math.round(y)},${Math.round(time)},1,0`);
      time += 1500 + next() * 1000;
    }
    const map = makeMap({ ar: 10, hitObjects });
    const away: number[] = [];
    for (const seed of [1, 2, 3]) {
      const inputs = generateAutoInputs(map, { cursor: { style: 'natural', seed } });
      expectPerfect(map, inputs);
      away.push(...beforeAppearing(map, inputs).away);
    }
    expect(away.length).toBeGreaterThan(100);
    away.sort((a, b) => a - b);
    // Only the slow wander (and the coast after the hit): no push away.
    expect(away[away.length >> 1]!).toBeLessThan(0.35);
    expect(away[away.length - 1]!).toBeLessThan(1);
  });

  it('rests by a near object off the playfield, not pulled onto the playfield away from it', () => {
    // Circles 70 px below the playfield, the second 4 px from the first
    // and 6 s later: near the cursor, though the point it was left at,
    // pulled onto the playfield, is more than 2 radii away.
    const map = makeMap({ cs: 6, ar: 10, hitObjects: ['103,457,1000,1,0', '100,454,7000,1,0'] });
    const R = map.difficulty.radius;
    let beyond = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const inputs = generateAutoInputs(map, { cursor: { style: 'natural', seed } });
      expectPerfect(map, inputs);
      // Wandering about it, it gets as far off the playfield as the object
      // is now and then (not held back on the playfield's side of it).
      const waiting = moves(inputs).filter((move) => move.time >= 1100 && move.time <= 6900);
      if (waiting.some((move) => move.y >= 453.5)) beyond++;
      const measured = beforeAppearing(map, inputs);
      // Near: measured as such, not as progress towards it.
      expect(measured.maxProgress).toBe(Number.NEGATIVE_INFINITY);
      expect(Math.max(...measured.away)).toBeLessThan(1);
      const distances = waiting.map((move) => Math.hypot(move.x - 100, move.y - 454));
      expect(Math.max(...distances)).toBeLessThan(1.5 * R);
    }
    expect(beyond).toBeGreaterThan(14);
  });

  it('rests by a near object at the edge after a slider ending off the playfield', () => {
    // The slider ends 2 radii or more from the next object, but the point
    // it ends at, pulled onto the playfield, is near it: off the top, the
    // right and the left.
    const cases = [
      ['256,100,1000,2,0,L|256:-70,1,170', '256,10,6000,1,0'],
      ['400,300,1000,2,0,L|600:300,1,200', '505,300,6000,1,0'],
      ['100,200,1000,2,0,L|-80:200,1,180', '5,200,6000,1,0'],
    ];
    for (const hitObjects of cases) {
      for (const mods of [[], applied('HR')]) {
        for (const cs of [2, 4, 6]) {
          const map = makeMap({ cs, ar: 9, hitObjects }, mods);
          const R = map.difficulty.radius;
          const [slider, circle] = map.hitObjects as [Slider, (typeof map.hitObjects)[number]];
          const centre = circle.stackedPosition;
          const appear = circle.time - map.difficulty.preempt;
          for (let seed = 1; seed <= 10; seed++) {
            const inputs = generateAutoInputs(map, { cursor: { style: 'natural', seed }, mods });
            const distances = moves(inputs)
              .filter((move) => move.time >= slider.endTime + 400 && move.time <= appear)
              .map((move) => Math.hypot(move.x - centre.x, move.y - centre.y));
            const label = `${hitObjects[1]} ${mods.length ? 'HR' : 'NM'} cs${cs} seed ${seed}`;
            // Near, measured as such (not as progress towards it).
            const measured = beforeAppearing(map, inputs);
            expect(measured.maxProgress, label).toBe(Number.NEGATIVE_INFINITY);
            expect(measured.away, label).toHaveLength(1);
            // Never further than it was (after the coast) by more than a radius.
            expect(Math.max(...distances) - distances[0]!, label).toBeLessThan(R);
          }
        }
      }
    }
  });

  it('measures an object right where the cursor was left as near, even with no least start', () => {
    // A stack 2 s apart: the direct style rests exactly on it.
    const map = makeMap({ ar: 10, hitObjects: ['200,200,1000,1,0', '200,200,3000,1,0'] });
    const inputs = generateAutoInputs(map, { cursor: { style: 'lazer' } });
    const measured = beforeAppearing(map, inputs, 0);
    expect(measured.progress).toEqual([]);
    expect(measured.away).toHaveLength(1);
  });

  it('leaves a slider after its last scoring point, loosely following the ball', () => {
    const map = makeMap({
      hitObjects: ['100,100,1000,2,0,L|450:100,1,350', '100,350,2350,1,0'],
    });
    const slider = map.hitObjects[0] as Slider;
    for (const seed of [1, 2, 3]) {
      const inputs = generateAutoInputs(map, { cursor: { style: 'natural', seed } });
      expectPerfect(map, inputs);
      const list = moves(inputs);
      const R = map.difficulty.radius;
      let sum = 0;
      let n = 0;
      for (let t = slider.time + 50; t <= sliderLastPoint(slider); t += 8) {
        const at = cursorAt(list, t);
        const ball = sliderBallPositionAt(slider, t);
        sum += Math.hypot(at.x - ball.x, at.y - ball.y) / R;
        n++;
      }
      // Players: 0.44 to 0.6 radii from the ball on average.
      expect(sum / n).toBeGreaterThan(0.2);
      expect(sum / n).toBeLessThan(0.9);
    }
  });

  it('lets short, fast sliders come to it and cuts towards the next object, always all 300s', () => {
    // 240 BPM at twice the speed: 1.12 px/ms, so a 140 px slider lasts 125 ms.
    const timingPoints = ['0,250,4,2,0,100,1,0', '0,-50,4,2,0,100,0,0'];
    const hitObjects: string[] = [];
    for (let k = 0; k < 16; k++) {
      const t = 1000 + k * 1000;
      const y = 60 + (k % 3) * 60;
      // The next circle off to the side of the slider's end.
      hitObjects.push(
        `60,${y},${t},1,0`,
        `160,${y},${t + 250},2,0,L|300:${y},1,140`,
        `330,${y + 130},${t + 500},1,0`,
      );
    }
    const R = (map: ProcessedBeatmap): number => map.difficulty.radius;
    const map = makeMap({ timingPoints, hitObjects });
    const sliders = map.hitObjects.filter((object) => object.kind === 'slider') as Slider[];
    expect(sliders[0]!.endTime - sliders[0]!.time).toBeCloseTo(125, 0);
    const endDistance: number[] = [];
    const towardNext: number[] = [];
    for (let seed = 1; seed <= 6; seed++) {
      const list = moves(generateAutoInputs(map, { cursor: { style: 'natural', seed } }));
      sliders.forEach((slider) => {
        const next = map.hitObjects[slider.index + 1]!;
        const at = cursorAt(list, slider.endTime);
        const end = slider.stackedEndPosition;
        endDistance.push(Math.hypot(at.x - end.x, at.y - end.y) / R(map));
        const away = Math.hypot(next.stackedPosition.x - end.x, next.stackedPosition.y - end.y);
        const left = Math.hypot(next.stackedPosition.x - at.x, next.stackedPosition.y - at.y);
        towardNext.push(1 - left / away);
      });
    }
    const median = (values: number[]): number =>
      [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
    // Players (100 to 150 ms): 1.38 radii from the end, 26 % of the way on
    // (here less: getting that far by then took a flick off the slider,
    // which looks like cutting it at the wrong moment).
    expect(median(endDistance)).toBeGreaterThan(1.2);
    expect(median(endDistance)).toBeLessThan(1.8);
    expect(median(towardNext)).toBeGreaterThan(0.1);
    expect(median(towardNext)).toBeLessThan(0.4);
    // Still all 300s under every timing the game uses, also EZ with DT.
    for (const mods of [[], applied('DT'), applied('HT'), applied('EZ', 'DT'), applied('HR')]) {
      const rules = createRules({ client: 'stable', mods });
      for (let seed = 1; seed <= 6; seed++) {
        const modded = processBeatmap(
          parseBeatmap(osuFile({ timingPoints, hitObjects }), rules.client),
          {
            mods: rules.mods,
          },
        );
        const inputs = generateAutoInputs(modded, { cursor: { style: 'natural', seed }, mods });
        expectPerfect(modded, inputs, { rules });
      }
    }
  });

  it('keys a fast stream whose rhythm changes the same in a part as in the whole map', () => {
    // Blocks of six circles 100, 80, 105 and 70 ms apart: always under the
    // single-tap limit, but a new rhythm every block.
    const gaps = [100, 80, 105, 70];
    const hitObjects: string[] = [];
    let t = 1000;
    for (let block = 0; block < 12; block++) {
      for (let j = 0; j < 6; j++) {
        const k = hitObjects.length;
        hitObjects.push(`${100 + ((k * 37) % 300)},${100 + (k % 2) * 120},${t},1,0`);
        t += gaps[block % 4]!;
      }
    }
    const whole = makeMap({ hitObjects });
    const keysOf = (inputs: readonly GameInput[]): Map<number, unknown> =>
      new Map(
        inputs.flatMap((input) =>
          input.type === 'press' ? [[Math.round(input.time), input.source] as const] : [],
        ),
      );
    for (let seed = 1; seed <= 6; seed++) {
      const cursor: AutoCursorOptions = { style: 'natural', seed, keys: 'hybrid' };
      const wholeKeys = keysOf(generateAutoInputs(whole, { cursor }));
      for (const drop of [5, 13, 20]) {
        const part = { ...whole, hitObjects: whole.hitObjects.slice(drop) } as ProcessedBeatmap;
        const partKeys = keysOf(generateAutoInputs(part, { cursor }));
        // After the part's first rhythm change.
        const after = whole.hitObjects[drop + 12]!.time;
        const compared = [...partKeys].filter(([time]) => time >= after);
        expect(compared.length).toBeGreaterThan(20);
        for (const [time, source] of compared) {
          expect(source, `seed ${seed}, from object ${drop}, ${time} ms`).toBe(wholeKeys.get(time));
        }
      }
    }
  });

  it('keys a stream the same in a part ending inside it as in the whole map', () => {
    // A stream of 80 circles 105 ms apart (tapped with one key or
    // alternated, streak by streak), between slow hits.
    let state = 7;
    const rnd = (): number => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return state / 0x7fffffff;
    };
    const hitObjects: string[] = [];
    let t = 1000;
    const add = (count: number, gap: number): void => {
      for (let j = 0; j < count; j++) {
        hitObjects.push(
          `${100 + Math.floor(rnd() * 300)},${100 + Math.floor(rnd() * 200)},${t},1,0`,
        );
        t += gap;
      }
    };
    add(10, 400);
    const streamStart = t;
    add(80, 105);
    add(10, 400);
    const whole = makeMap({ hitObjects });
    const keysUntil = (inputs: readonly GameInput[], until: number): unknown[] =>
      inputs.flatMap((input) =>
        input.type === 'press' && input.time >= streamStart && input.time <= until
          ? [input.source]
          : [],
      );
    for (const cutAt of [50, 51]) {
      const cut = streamStart + cutAt * 105;
      const part = {
        ...whole,
        hitObjects: whole.hitObjects.filter((object) => object.time <= cut),
      } as ProcessedBeatmap;
      for (let seed = 1; seed <= 20; seed++) {
        const cursor: AutoCursorOptions = { style: 'natural', seed, keys: 'hybrid' };
        expect(
          keysUntil(generateAutoInputs(part, { cursor }), cut - 2000),
          `cut after ${cutAt}, seed ${seed}`,
        ).toEqual(keysUntil(generateAutoInputs(whole, { cursor }), cut - 2000));
      }
    }
  });

  it('alternates fast hits across the rhythm changes of a stream, as players do', () => {
    // Blocks of 2 to 7 circles, each at its own rhythm, fast or not.
    let state = 4242;
    const rnd = (): number => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return state / 0x7fffffff;
    };
    let fast = 0;
    let same = 0;
    for (let trial = 0; trial < 15; trial++) {
      const hitObjects: string[] = [];
      let t = 1000;
      for (let block = 0; block < 10; block++) {
        const gap = [70, 85, 95, 100, 105, 108, 140, 200][Math.floor(rnd() * 8)]!;
        const count = 2 + Math.floor(rnd() * 6);
        for (let j = 0; j < count; j++) {
          hitObjects.push(
            `${50 + Math.floor(rnd() * 400)},${50 + Math.floor(rnd() * 300)},${t},1,0`,
          );
          t += gap;
        }
      }
      const map = makeMap({ hitObjects });
      for (let seed = 1; seed <= 6; seed++) {
        const presses = pressesOf(
          generateAutoInputs(map, { cursor: { style: 'natural', seed, keys: 'hybrid' } }),
        ).map(({ input }) => input);
        for (let k = 1; k < presses.length; k++) {
          if (presses[k]!.time - presses[k - 1]!.time >= 90) continue;
          fast++;
          if (presses[k]!.source === presses[k - 1]!.source) same++;
        }
      }
    }
    // Players all alternate below about 90 ms; the few left are streaks of
    // 85 to 95 ms tapped with one key, pressed a little early.
    expect(fast).toBeGreaterThan(500);
    expect(same / fast).toBeLessThan(0.05);
  });

  it('sweeps through a chain of short sliders, always all 300s', () => {
    // 210 BPM: 36 px sliders of about 73 ms, one every 143 ms, turning as
    // they go (a chain like those of fast Extra maps).
    const timingPoints = ['0,285.714,4,2,0,100,1,0'];
    const hitObjects: string[] = [];
    let [x, y] = [120, 120];
    for (let k = 0; k < 24; k++) {
      const angle = (k * 50 * Math.PI) / 180;
      const [ex, ey] = [x + 36 * Math.cos(angle), y + 36 * Math.sin(angle)];
      hitObjects.push(
        `${Math.round(x)},${Math.round(y)},${1000 + k * 143},2,0,L|${Math.round(ex)}:${Math.round(ey)},1,36`,
      );
      [x, y] = [ex + 40 * Math.cos(angle + 0.6), ey + 40 * Math.sin(angle + 0.6)];
      if (x < 40 || x > 470 || y < 40 || y > 340) [x, y] = [256, 192];
    }
    const map = makeMap({ timingPoints, hitObjects });
    const sliders = map.hitObjects as Slider[];
    expect(sliders[0]!.endTime - sliders[0]!.time).toBeGreaterThan(65);
    expect(sliders[0]!.endTime - sliders[0]!.time).toBeLessThan(80);
    const straightness: number[] = [];
    for (let seed = 1; seed <= 4; seed++) {
      const inputs = generateAutoInputs(map, { cursor: { style: 'natural', seed } });
      expectPerfect(map, inputs);
      const list = moves(inputs);
      const presses = pressesOf(inputs).map((press) => press.input.time);
      for (let k = 0; k + 1 < presses.length; k++) {
        let length = 0;
        let last = cursorAt(list, presses[k]!);
        for (let t = presses[k]! + 4; t <= presses[k + 1]!; t += 4) {
          const q = cursorAt(list, t);
          length += Math.hypot(q.x - last.x, q.y - last.y);
          last = q;
        }
        const a = cursorAt(list, presses[k]!);
        if (length > 1) straightness.push(Math.hypot(last.x - a.x, last.y - a.y) / length);
      }
    }
    straightness.sort((a, b) => a - b);
    // Players: 0.95 from head to head (median), one sweep rather than
    // following each ball to its end and turning back.
    expect(straightness[Math.floor(straightness.length / 2)]!).toBeGreaterThan(0.9);
    for (const mods of [applied('DT'), applied('EZ', 'DT'), applied('HT')]) {
      const rules = createRules({ client: 'stable', mods });
      const modded = processBeatmap(
        parseBeatmap(osuFile({ timingPoints, hitObjects }), rules.client),
        {
          mods: rules.mods,
        },
      );
      for (let seed = 1; seed <= 4; seed++) {
        const inputs = generateAutoInputs(modded, { cursor: { style: 'natural', seed }, mods });
        expectPerfect(modded, inputs, { rules });
      }
    }
  });

  it('never stands still while playing, not even on a stack', () => {
    const map = makeMap({
      hitObjects: [
        '100,100,1000,1,0',
        ...Array.from({ length: 6 }, (_, i) => `300,200,${2000 + 150 * i},1,0`),
        '100,300,3500,1,0',
      ],
    });
    for (const cursor of NATURAL) {
      const inputs = generateAutoInputs(map, { cursor });
      expectPerfect(map, inputs);
      // Through the stack (waiting, a cursor may stop dead).
      expect(standsStill(moves(inputs), 2000, 2800)).toBe(false);
      const clicks = pressPositions(inputs).slice(1, 7);
      expect(new Set(clicks.map(([, x, y]) => `${x},${y}`)).size).toBe(6);
    }
  });

  it('is perfect and within the bounds on random maps, under DT too', () => {
    let state = 77;
    const next = (): number => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return state / 0x7fffffff;
    };
    // The fast sliders' own draws (the other draws as before they were added).
    let fastState = 91;
    const fast = (): number => {
      fastState = (fastState * 1103515245 + 12345) & 0x7fffffff;
      return fastState / 0x7fffffff;
    };
    for (let trial = 0; trial < 30; trial++) {
      const ar = [3, 5, 7, 9, 10][Math.floor(next() * 5)]!;
      const od = [4, 8, 10][Math.floor(next() * 3)]!;
      const hitObjects: string[] = [];
      let time = 1000;
      const count = 8 + Math.floor(next() * 10);
      for (let k = 0; k < count; k++) {
        const t = Math.round(time);
        const x = 20 + Math.floor(next() * 470);
        const y = 20 + Math.floor(next() * 340);
        const kind = next();
        if (kind < 0.12 && k > 0) {
          const d = 400 + Math.floor(next() * 600);
          hitObjects.push(`256,192,${t},12,0,${t + d}`);
          time += d;
        } else if (kind < 0.25 && fast() < 0.6) {
          // A long curved slider (fast at a high slider velocity).
          const length = 200 + Math.floor(fast() * 250);
          const repeats = 1 + Math.floor(fast() * 3);
          const [x1, y1] = [Math.min(500, x + 150), Math.min(380, y + 150)];
          hitObjects.push(
            `${x},${y},${t},2,0,B|${x1}:${y1}|${Math.min(500, x + 300)}:${y},${repeats},${length}`,
          );
          time += (length / 140) * 500 * repeats;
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
        time += 30 + next() * (next() < 0.5 ? 200 : 1500);
      }
      // Slider velocity up to 8 times (fast sliders, every frame of them tracked).
      const sv = fast() < 0.5 ? 1 + Math.floor(fast() * 8) : 1;
      const timingPoints = ['0,500,4,1,0,100,1,0', `0,${-100 / sv},4,1,0,100,0,0`];
      const map = makeMap({ ar, od, hitObjects, timingPoints });
      const cursor: AutoCursorOptions = {
        style: 'natural',
        keys: (['hybrid', 'single', 'alternate'] as const)[trial % 3]!,
        seed: 1 + Math.floor(next() * 1000),
      };
      const mods = next() < 0.3 ? [dt(1.5)] : [];
      const inputs = generateAutoInputs(map, { cursor, mods });
      expectPerfect(map, inputs, { mods });
      expect(outsidePlayfield(map, inputs), `trial ${trial}`).toBeLessThanOrEqual(64);
      expectWithinBounds(map, inputs, cursor);
    }
  });

  it('plays a tap during a slider no worse than lazer', () => {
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

  it('clicks the head of a slider shorter than half a millisecond', () => {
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
    for (const cursor of NATURAL) {
      expectPerfect(map, generateAutoInputs(map, { cursor }));
    }
  });

  it('presses the head of a zero-length slider on time, never after its end', () => {
    for (const od of [0, 5, 10]) {
      const map = makeMap({
        od,
        hitObjects: [
          '100,100,1000,1,0',
          '300,300,1600,2,0,L|300:300,3,0',
          '100,300,2200,1,0',
          '300,100,2800,2,0,L|300:100,1,0',
          '100,100,3400,1,0',
        ],
      });
      expect(map.hitObjects[1]!.endTime).toBe(map.hitObjects[1]!.time);
      for (let seed = 1; seed <= 40; seed++) {
        const inputs = generateAutoInputs(map, { cursor: { style: 'natural', seed } });
        expectPerfect(map, inputs);
      }
    }
  });

  it('with travel off: moves only while playing the objects, on the same path', () => {
    for (const cursor of NATURAL) {
      const inputs = generateAutoInputs(beatmap, { cursor, travel: false });
      const full = generateAutoInputs(beatmap, { cursor });
      const objects = beatmap.hitObjects;
      const onPath = new Set(moves(full).map((move) => `${move.time},${move.x},${move.y}`));
      for (const move of moves(inputs)) {
        expect(
          objects.some((o) => move.time >= o.time - 40 && move.time <= o.endTime + 40),
          `${JSON.stringify(cursor)} ${move.time}`,
        ).toBe(true);
        expect(onPath.has(`${move.time},${move.x},${move.y}`)).toBe(true);
      }
      expect(pressPositions(inputs)).toEqual(pressPositions(full));
      expect(inputs.filter((input) => input.type !== 'move')).toEqual(
        full.filter((input) => input.type !== 'move'),
      );
    }
  });
});
