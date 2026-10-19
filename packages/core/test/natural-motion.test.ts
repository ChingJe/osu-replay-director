import { describe, expect, it } from 'vitest';
import { generateAutoInputs } from '../src/auto/auto.ts';
import { motionJitter } from '../src/auto/natural/jitter.ts';
import { hermiteMove, stateOf, withinPlayfield } from '../src/auto/natural/pieces.ts';
import type { Vec } from '../src/auto/natural/types.ts';
import type { ProcessedBeatmap } from '../src/objects/types.ts';
import { PLAYFIELD_MARGIN, cursorAt, expectPerfect, moves } from './auto-cursor-checks.ts';
import { makeMap } from './game-helpers.ts';
import { pressesOf } from './auto-measure.ts';

// The natural cursor's wobble during moves between hits.

/** Jumps of about 5 radii, `gap` ms apart, back and forth on a slant. */
function jumps(gap: number): ProcessedBeatmap {
  return makeMap({
    hitObjects: Array.from({ length: 40 }, (_, k) => {
      const x = k % 2 === 0 ? 120 : 300;
      const y = 120 + (k % 4 < 2 ? 0 : 90) + (k % 2) * 40;
      return `${x},${y},${1000 + k * gap},1,0`;
    }),
  });
}

/** Least-squares cubic through (u, v); the fitted values. */
function cubicFitted(us: readonly number[], vs: readonly number[]): number[] {
  const n = 4;
  const a = Array.from({ length: n }, () => new Array<number>(n + 1).fill(0));
  us.forEach((u, k) => {
    const pw = [1, u, u * u, u * u * u];
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) a[r]![c]! += pw[r]! * pw[c]!;
      a[r]![n]! += pw[r]! * vs[k]!;
    }
  });
  for (let col = 0; col < n; col++) {
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = a[r]![col]! / a[col]![col]!;
      for (let c = col; c <= n; c++) a[r]![c]! -= f * a[col]![c]!;
    }
  }
  const coef = a.map((row, r) => row[n]! / row[r]!);
  return us.map((u) => coef[0]! + coef[1]! * u + coef[2]! * u * u + coef[3]! * u * u * u);
}

/**
 * Median over the moves between presses of the root mean square distance
 * (px) of the cursor, sampled at 60 Hz, from a cubic fit of the move.
 */
function wobbleOf(map: ProcessedBeatmap, seed: number): number {
  const inputs = generateAutoInputs(map, { cursor: { style: 'natural', seed } });
  expectPerfect(map, inputs);
  const list = moves(inputs);
  const presses = pressesOf(inputs).map((press) => press.input.time);
  const values: number[] = [];
  for (let k = 1; k < presses.length; k++) {
    const [t0, t1] = [presses[k - 1]!, presses[k]!];
    const times: number[] = [];
    for (let t = t0; t <= t1; t += 1000 / 60) times.push(t);
    const us = times.map((t) => (t - t0) / (t1 - t0));
    const xs = times.map((t) => cursorAt(list, t).x);
    const ys = times.map((t) => cursorAt(list, t).y);
    const fx = cubicFitted(us, xs);
    const fy = cubicFitted(us, ys);
    let sum = 0;
    xs.forEach((x, j) => {
      sum += (x - fx[j]!) ** 2 + (ys[j]! - fy[j]!) ** 2;
    });
    values.push(Math.sqrt(sum / xs.length));
  }
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)]!;
}

describe("the natural cursor's wobble", () => {
  it('is irregular during fast moves, as players are (about 3 to 4 px on jumps of 5 radii)', () => {
    // Players: 3.7 px at 150 to 250 ms between the hits, 2.7 px at 80 to 150 ms.
    // A smooth path alone stays at about 1.7 and 2.4 px here.
    for (const [gap, least] of [
      [130, 2.2],
      [200, 2.8],
    ] as const) {
      const map = jumps(gap);
      const values = [1, 2, 3].map((seed) => wobbleOf(map, seed));
      for (const value of values) {
        expect(value, `${gap} ms`).toBeGreaterThan(least);
        expect(value, `${gap} ms`).toBeLessThan(6);
      }
    }
  });

  it('bows a curve through its objects, and a zigzag or a big jump either way', () => {
    /**
     * Shares of the moves (by press) whose largest bulge is away from both
     * the object before and the one after, and on the side of the one after.
     */
    const bows = (map: ProcessedBeatmap): { away: number; towardNext: number } => {
      let away = 0;
      let toward = 0;
      let all = 0;
      for (const seed of [1, 2, 3, 4]) {
        const inputs = generateAutoInputs(map, { cursor: { style: 'natural', seed } });
        const list = moves(inputs);
        const presses = pressesOf(inputs).map((press) => press.input.time);
        for (let k = 2; k + 1 < presses.length; k++) {
          const a = cursorAt(list, presses[k - 1]!);
          const b = cursorAt(list, presses[k]!);
          const before = map.hitObjects[k - 2]!.stackedPosition;
          const next = map.hitObjects[k + 1]!.stackedPosition;
          const [dx, dy] = [b.x - a.x, b.y - a.y];
          const side = (x: number, y: number): number => -(x - a.x) * dy + (y - a.y) * dx;
          let most = 0;
          for (let t = presses[k - 1]!; t <= presses[k]!; t += 4) {
            const q = cursorAt(list, t);
            if (Math.abs(side(q.x, q.y)) > Math.abs(most)) most = side(q.x, q.y);
          }
          all++;
          const n = Math.sign(side(next.x, next.y));
          if (Math.sign(most) === n) toward++;
          if (Math.sign(most) === -n && Math.sign(side(before.x, before.y)) === n) away++;
        }
      }
      return { away: away / all, towardNext: toward / all };
    };
    // Players: on short fast moves along a curve (the objects before and
    // after on the same side), about 0.9 away from both; between a zigzag's
    // corners (on opposite sides), either side about evenly; on jumps of 7
    // radii or more, either side about evenly too.
    const curve = makeMap({
      hitObjects: Array.from({ length: 40 }, (_, k) => {
        const angle = (k * 43 * Math.PI) / 180;
        const x = 256 + 150 * Math.cos(angle);
        const y = 192 + 150 * Math.sin(angle);
        return `${Math.round(x)},${Math.round(y)},${1000 + k * 120},1,0`;
      }),
    });
    expect(bows(curve).away).toBeGreaterThan(0.75);
    /** A zigzag of `spread` px jumps, 150 ms apart. */
    const zigzag = (spread: number): ProcessedBeatmap =>
      makeMap({
        hitObjects: Array.from({ length: 40 }, (_, k) => {
          const x = 256 + (k % 2 === 0 ? -spread / 2 : spread / 2);
          const y = 60 + (k % 8) * 35;
          return `${Math.round(x)},${y},${1000 + k * 150},1,0`;
        }),
      });
    for (const spread of [110, 300]) {
      const { towardNext } = bows(zigzag(spread));
      expect(towardNext, `${spread}`).toBeGreaterThan(0.4);
      expect(towardNext, `${spread}`).toBeLessThan(0.65);
    }
  });

  it('comes back smoothly from a slider ending off the playfield, and stays near it', () => {
    // 250 px from x 474 to the right (ends near x 724) or from x 40 to the
    // left (ends near x -210); the next circle comes seconds later.
    const cases = [
      ['474,83,1000,2,0,L|505:83,1,250', '368,25,4500,1,0'],
      ['40,300,1000,2,0,L|0:300,1,250', '20,20,6000,1,0'],
    ];
    for (const hitObjects of cases) {
      const map = makeMap({ hitObjects });
      const end = map.hitObjects[0]!.endTime;
      const appear = map.hitObjects[1]!.time - map.difficulty.preempt;
      for (let seed = 1; seed <= 8; seed++) {
        const label = `${hitObjects[0]}, seed ${seed}`;
        const inputs = generateAutoInputs(map, { cursor: { style: 'natural', seed } });
        const list = moves(inputs);
        let fastest = 0;
        let outside = 0;
        for (let k = 1; k < list.length; k++) {
          const [a, b] = [list[k - 1]!, list[k]!];
          if (a.time < end - 100 || b.time > appear) continue;
          fastest = Math.max(
            fastest,
            Math.hypot(b.x - a.x, b.y - a.y) / Math.max(1, b.time - a.time),
          );
          if (b.time > end + 300) {
            outside = Math.max(outside, -b.x, b.x - 512, -b.y, b.y - 384);
          }
        }
        // A smooth return (a jump of 160 px in one sample was 19 px per ms).
        expect(fastest, label).toBeLessThan(5);
        expect(outside, label).toBeLessThanOrEqual(PLAYFIELD_MARGIN);
        // The progress towards the next object before it appears, from the
        // slider's end pulled within reach of the playfield (from the end
        // itself, the way back to the playfield would count).
        const [ox, oy] = withinPlayfield([cursorAt(list, end).x, cursorAt(list, end).y]);
        const { x: cx, y: cy } = map.hitObjects[1]!.stackedPosition;
        const d0 = Math.hypot(cx - ox, cy - oy);
        let progress = 0;
        for (const move of list) {
          if (move.time < end || move.time > appear) continue;
          progress = Math.max(progress, (d0 - Math.hypot(cx - move.x, cy - move.y)) / d0);
        }
        expect(progress, label).toBeLessThanOrEqual(0.62);
      }
    }
  });

  it('turns a flowing move into its hit late, straighter before, with the same velocity at the hit', () => {
    // From (0, 0) to (300, 0) in 150 ms, leaving the hit upwards and to the right.
    const a = { t: 0, p: [0, 0] as Vec, v: [2, 0] as Vec };
    const b = { t: 150, p: [300, 0] as Vec, v: [1.5, -1.5] as Vec };
    const shape = { warp: 0, bend: 0, tangentCap: 1000 };
    const plain = hermiteMove(a, b, shape);
    const late = hermiteMove(a, b, { ...shape, turnNearEnd: 8 });
    const end = (piece: typeof plain): Vec => stateOf(piece, 150).v;
    expect(end(late)[0]).toBeCloseTo(end(plain)[0], 1);
    expect(end(late)[1]).toBeCloseTo(end(plain)[1], 1);
    // Up to 85 % of the move it stays nearer the straight line.
    const away = (piece: typeof plain): number => {
      let most = 0;
      for (let t = 0; t <= 127.5; t += 2.5) most = Math.max(most, Math.abs(piece.at(t)[1]));
      return most;
    };
    expect(away(late)).toBeLessThan(0.6 * away(plain));
  });

  it('grows with the speed, depends only on the time, and is off outside the moves', () => {
    const line =
      (speed: number) =>
      (time: number): Vec => [speed * time, 0];
    const size = (speed: number): number => {
      const jitter = motionJitter(5, 1, line(speed), [[-1e9, 1e9]]);
      let sum = 0;
      for (let t = 0; t < 20000; t += 7) {
        const [x, y] = jitter(t);
        sum += x * x + y * y;
      }
      return Math.sqrt(sum / (20000 / 7));
    };
    expect(size(2)).toBeGreaterThan(1.5 * size(0.5));
    const jitter = motionJitter(5, 1, line(1), [[-1e9, 1e9]]);
    expect(motionJitter(5, 1, line(1), [[-1e9, 1e9]])(1234.5)).toEqual(jitter(1234.5));
    expect(motionJitter(6, 1, line(1), [[-1e9, 1e9]])(1234.5)).not.toEqual(jitter(1234.5));
    expect(motionJitter(5, 1, line(1), [])(1234.5)).toEqual([0, 0]);
    // At rest: nothing (the tremor is separate).
    expect(motionJitter(5, 1, () => [100, 100], [[-1e9, 1e9]])(1234.5)).toEqual([0, 0]);
    // Faded in after leaving and out before the press.
    const move = motionJitter(5, 1, line(1), [[1000, 2000]]);
    expect(move(1000)).toEqual([0, 0]);
    expect(move(2000)).toEqual([0, 0]);
    expect(move(999)).toEqual([0, 0]);
    expect(Math.hypot(...move(1500))).toBeGreaterThan(0);
  });
});
