import { describe, expect, it } from 'vitest';
import { generateAutoInputs } from '../src/auto/auto.ts';
import { hitVelocity } from '../src/auto/natural/flow.ts';
import { followSlider } from '../src/auto/natural/follow.ts';
import { angleBetween } from '../src/auto/natural/geometry.ts';
import { gapSpans, motionJitter } from '../src/auto/natural/jitter.ts';
import { naturalStyle } from '../src/auto/natural/style.ts';
import { hermiteMove, stateOf } from '../src/auto/natural/pieces.ts';
import { PROGRESS_CAP } from '../src/auto/natural/gaps.ts';
import type { Context, NaturalObject, NaturalRun, Vec } from '../src/auto/natural/types.ts';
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

  it('flows through a stream on one curve, cutting its corners', () => {
    // Notes 32 px apart, 90 ms apart, round a circle of radius 110.
    const map = makeMap({
      hitObjects: Array.from({ length: 40 }, (_, k) => {
        const angle = (k * 32) / 110;
        const x = 256 + 110 * Math.cos(angle);
        const y = 192 + 110 * Math.sin(angle);
        return `${Math.round(x)},${Math.round(y)},${1000 + k * 90},1,0`;
      }),
    });
    const flows: number[] = [];
    const lengths: number[] = [];
    for (let seed = 1; seed <= 8; seed++) {
      const inputs = generateAutoInputs(map, { cursor: { style: 'natural', seed } });
      const list = moves(inputs);
      const presses = pressesOf(inputs).map((press) => press.input.time);
      const speedAt = (t: number): number => {
        const [a, b] = [cursorAt(list, t - 1000 / 120), cursorAt(list, t + 1000 / 120)];
        return Math.hypot(b.x - a.x, b.y - a.y) / (1000 / 60);
      };
      for (let k = 2; k + 2 < presses.length; k++) {
        flows.push(speedAt(presses[k]!) / speedAt((presses[k]! + presses[k + 1]!) / 2));
      }
      // The path's length over the notes' (at 60 Hz, from the 3rd to the 38th note).
      let path = 0;
      let last = cursorAt(list, presses[2]!);
      for (let t = presses[2]! + 1000 / 60; t <= presses[37]!; t += 1000 / 60) {
        const q = cursorAt(list, t);
        path += Math.hypot(q.x - last.x, q.y - last.y);
        last = q;
      }
      lengths.push(path / (35 * 32));
    }
    const median = (a: number[]): number => [...a].sort((x, y) => x - y)[a.length >> 1]!;
    // Players: the speed at a click 1.01 times that halfway between clicks
    // (median), the path 0.98 times as long as through the centres (a
    // polygon through the notes, slowing at each: 0.74 to 0.84, and 1.02).
    expect(median(flows)).toBeGreaterThan(0.88);
    expect(median(lengths)).toBeLessThan(1);
  });

  it('bows jumps in a row each its own way', () => {
    // A star: jumps of 300 px, 150 ms apart, always turning the same way.
    const map = makeMap({
      hitObjects: Array.from({ length: 60 }, (_, k) => {
        const angle = (k * 144 * Math.PI) / 180;
        return `${Math.round(256 + 160 * Math.cos(angle))},${Math.round(192 + 160 * Math.sin(angle))},${1000 + k * 150},1,0`;
      }),
    });
    let num = 0;
    let den = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const inputs = generateAutoInputs(map, { cursor: { style: 'natural', seed } });
      const list = moves(inputs);
      const presses = pressesOf(inputs).map((press) => press.input.time);
      /** The signed sideways offset (share of the distance) halfway through each jump. */
      const arcs: number[] = [];
      for (let k = 1; k < presses.length; k++) {
        const a = cursorAt(list, presses[k - 1]!);
        const b = cursorAt(list, presses[k]!);
        const q = cursorAt(list, (presses[k - 1]! + presses[k]!) / 2);
        const [dx, dy] = [b.x - a.x, b.y - a.y];
        arcs.push((-(q.x - a.x) * dy + (q.y - a.y) * dx) / (dx * dx + dy * dy));
      }
      const m = arcs.reduce((sum, x) => sum + x, 0) / arcs.length;
      for (let k = 1; k < arcs.length; k++) {
        num += (arcs[k]! - m) * (arcs[k - 1]! - m);
        den += (arcs[k]! - m) ** 2;
      }
    }
    // Players: -0.1 to -0.16 from one jump to the next at 125 to 170 ms (a
    // share kept from the jump before, or bowing away from the objects on
    // either side, makes it positive).
    expect(num / den).toBeLessThan(0);
  });

  it('bows either way, wherever the objects before and after lie', () => {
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
    // Players' arcs over the middle of a jump go either way about evenly,
    // along a curve (the objects before and after on the same side) as
    // between a zigzag's corners (on opposite sides).
    const curve = makeMap({
      hitObjects: Array.from({ length: 40 }, (_, k) => {
        const angle = (k * 43 * Math.PI) / 180;
        const x = 256 + 150 * Math.cos(angle);
        const y = 192 + 150 * Math.sin(angle);
        return `${Math.round(x)},${Math.round(y)},${1000 + k * 120},1,0`;
      }),
    });
    expect(bows(curve).away).toBeGreaterThan(0.3);
    expect(bows(curve).away).toBeLessThan(0.7);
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
    // 250 px from x 474 to the right (ends near x 724), 520 px (near x 994)
    // or from x 40 to the left (ends near x -210); the next circle comes
    // seconds later.
    const cases = [
      ['474,83,1000,2,0,L|505:83,1,250', '368,25,4500,1,0'],
      ['474,83,1000,2,0,L|505:83,1,520', '368,25,6500,1,0'],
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
        /** When it is first back within the margin. */
        let back = Number.POSITIVE_INFINITY;
        // At 60 Hz (frames a millisecond apart may show different reports).
        for (let t = end - 100; t + 1000 / 60 <= appear; t += 1000 / 60) {
          const [a, b] = [cursorAt(list, t), cursorAt(list, t + 1000 / 60)];
          fastest = Math.max(fastest, Math.hypot(b.x - a.x, b.y - a.y) / (1000 / 60));
          const off = Math.max(-b.x, b.x - 512, -b.y, b.y - 384);
          if (t > end && off <= PLAYFIELD_MARGIN) back = Math.min(back, t);
          if (t > back) outside = Math.max(outside, off);
        }
        // Back within the margin soon (the further, the longer), then staying.
        expect(back - end, label).toBeLessThan(800);
        // A smooth return, however far (a jump of 160 px in one sample was
        // 19 px per ms; players' twitches and circles while waiting reach 2.5
        // to 4.4 px/ms at the 90th percentile).
        expect(fastest, label).toBeLessThan(5);
        expect(outside, label).toBeLessThanOrEqual(PLAYFIELD_MARGIN);
        // The progress towards the next object before it appears, from the
        // slider's end pulled into the playfield (from the end itself, the
        // way back to the playfield would count).
        const left = cursorAt(list, end);
        const [ox, oy] = [Math.min(512, Math.max(0, left.x)), Math.min(384, Math.max(0, left.y))];
        const { x: cx, y: cy } = map.hitObjects[1]!.stackedPosition;
        const d0 = Math.hypot(cx - ox, cy - oy);
        let progress = 0;
        for (const move of list) {
          if (move.time < end || move.time > appear) continue;
          progress = Math.max(progress, (d0 - Math.hypot(cx - move.x, cy - move.y)) / d0);
        }
        expect(progress, label).toBeLessThanOrEqual(PROGRESS_CAP + 0.02);
      }
    }
  });

  it('comes back from a slider ending off the playfield no faster than the time left needs', () => {
    // Sliders of 250 and 520 px to the right from x 474 (ending near x 724
    // and 994), the next circle 100 to 800 ms after their end.
    for (const length of [250, 520]) {
      for (const after of [100, 300, 550, 800]) {
        const end = 1000 + (length / 140) * 500;
        const next = Math.round(end + after);
        const map = makeMap({
          hitObjects: [`474,83,1000,2,0,L|505:83,1,${length}`, `368,25,${next},1,0`],
        });
        // Straight from the slider's end to the circle in the time between.
        const needed = Math.hypot(474 + length - 368, 83 - 25) / after;
        for (let seed = 1; seed <= 20; seed++) {
          const list = moves(generateAutoInputs(map, { cursor: { style: 'natural', seed } }));
          // Over two frames (a frame may show the pen a report late).
          const window = 2000 / 60;
          let fastest = 0;
          for (let t = end - 50; t + window <= next; t += 1000 / 60) {
            const [a, b] = [cursorAt(list, t), cursorAt(list, t + window)];
            fastest = Math.max(fastest, Math.hypot(b.x - a.x, b.y - a.y) / window);
          }
          // A move of its own to the circle peaks at about twice its mean
          // speed; a hurried return first and then the move (or a jump
          // back into the playfield) went 2.5 times as fast as needed.
          expect(fastest, `${length} px, ${after} ms, seed ${seed}`).toBeLessThan(3 * needed + 2);
        }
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

  it('wobbles less along the path in streams, and not while waiting', () => {
    // Players' paths through a stream flow at an even speed.
    const piece = (t0: number, t1: number, waiting = false) => ({
      t0,
      t1,
      at: (): Vec => [0, 0],
      ...(waiting ? { waiting } : {}),
    });
    const along = (gapReal: number, spacing: number): number =>
      gapSpans([piece(0, gapReal)], gapReal, spacing)[0]![2];
    expect(along(400, 5)).toBe(1);
    expect(along(80, 1)).toBeLessThan(0.5);
    expect(along(80, 2.75)).toBeGreaterThan(along(80, 1));
    expect(along(80, 2.75)).toBeLessThan(1);
    expect(
      gapSpans([piece(0, 50), piece(50, 900, true), piece(900, 1000), piece(1000, 1050)], 1050, 5),
    ).toEqual([
      [0, 50, 1],
      [900, 1050, 1],
    ]);
  });

  it('grows with the speed, depends only on the time, and is off outside the moves', () => {
    const line =
      (speed: number) =>
      (time: number): Vec => [speed * time, 0];
    const size = (speed: number): number => {
      const jitter = motionJitter(5, 1, line(speed), [[-1e9, 1e9, 1]]);
      let sum = 0;
      for (let t = 0; t < 20000; t += 7) {
        const [x, y] = jitter(t);
        sum += x * x + y * y;
      }
      return Math.sqrt(sum / (20000 / 7));
    };
    expect(size(2)).toBeGreaterThan(1.5 * size(0.5));
    const jitter = motionJitter(5, 1, line(1), [[-1e9, 1e9, 1]]);
    expect(motionJitter(5, 1, line(1), [[-1e9, 1e9, 1]])(1234.5)).toEqual(jitter(1234.5));
    expect(motionJitter(6, 1, line(1), [[-1e9, 1e9, 1]])(1234.5)).not.toEqual(jitter(1234.5));
    expect(motionJitter(5, 1, line(1), [])(1234.5)).toEqual([0, 0]);
    // At rest: nothing (the tremor is separate).
    expect(motionJitter(5, 1, () => [100, 100], [[-1e9, 1e9, 1]])(1234.5)).toEqual([0, 0]);
    // Faded in after leaving and out before the press.
    const move = motionJitter(5, 1, line(1), [[1000, 2000, 1]]);
    expect(move(1000)).toEqual([0, 0]);
    expect(move(2000)).toEqual([0, 0]);
    expect(move(999)).toEqual([0, 0]);
    expect(Math.hypot(...move(1500))).toBeGreaterThan(0);
  });
});

describe("the natural cursor's velocity at a hit", () => {
  const R = 36;
  const velocities = (gap: number, spacing: number, seed: number) =>
    hitVelocity(
      { d: [spacing * R, 0], dt: gap },
      { d: [0, spacing * R], dt: gap },
      1,
      seed,
      7,
      naturalStyle(seed),
      R,
    );

  it('leaves a jump straight for the next object, having turned into it part of the way', () => {
    const turnedLeft: number[] = [];
    for (let seed = 1; seed <= 30; seed++) {
      const { arrive, leave } = velocities(200, 5, seed);
      // The rest of the turn happens at the hit itself.
      expect(Math.abs(angleBetween(leave, [0, 1]))).toBeLessThan(1e-9);
      turnedLeft.push(Math.abs(angleBetween(arrive, [0, 1])));
    }
    // Part of the way still to turn (a tenth of it or more, median).
    turnedLeft.sort((a, b) => a - b);
    expect(turnedLeft[15]).toBeGreaterThan(0.1 * (Math.PI / 2));
  });

  it('leaves a stream note as it arrives', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { arrive, leave } = velocities(80, 1, seed);
      expect(leave[0]).toBeCloseTo(arrive[0], 9);
      expect(leave[1]).toBeCloseTo(arrive[1], 9);
    }
  });
});

describe("the natural cursor's lean off a slider", () => {
  // A 150 ms slider from (100, 192) to (300, 192), then an object 208 px
  // below its end.
  const R = 36;
  const slider: NaturalObject = {
    kind: 'slider',
    index: 0,
    t: 0,
    end: 150,
    x: 100,
    y: 192,
    ex: 300,
    ey: 192,
    last: 114,
    checks: [114, 115],
    slides: 1,
    appear: -1000,
    halfSpins: 0,
  };
  const contextOf = (seed: number): Context => ({
    run: {
      radius: R,
      objects: [slider],
      ballAt: (_k: number, time: number): Vec => [100 + (200 * time) / 150, 192],
      checkedBallsAt: (_k: number, time: number): Vec[] => [[100 + (200 * time) / 150, 192]],
    } as unknown as NaturalRun,
    seed,
    rate: 1,
    style: naturalStyle(seed),
  });
  /** How far the cursor has leant towards the next object, pressed at `nextPress`, when it leaves. */
  const leanAt = (seed: number, nextPress: number): number => {
    const follow = (next: Vec | null) =>
      followSlider(contextOf(seed), 0, 0, [100, 192], [0, 0], 150, next, nextPress);
    const leant = follow([300, 400]).at(150);
    const plain = follow(null).at(150);
    return Math.hypot(leant[0] - plain[0], leant[1] - plain[1]);
  };
  // It leans over the last 37.5 ms (a quarter of the slider).
  const leanTime = 37.5;

  it('leans no faster than a set speed before a quick move on', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const far = leanAt(seed, 250);
      // 0.8 px per real ms at most (the slider would allow 1.4 radii).
      expect(far).toBeLessThan(0.8 * leanTime + 0.01);
      expect(far).toBeGreaterThan(0.5 * 0.8 * leanTime);
    }
  });

  it('leans no faster than half the mean speed of a slow move on', () => {
    for (let seed = 1; seed <= 10; seed++) {
      // About 210 px (from where it follows the ball) in 2 s: about 0.1 px
      // per ms, half of that over the lean.
      const far = leanAt(seed, 2150);
      expect(far).toBeLessThan((0.5 * 220 * leanTime) / 2000);
      expect(far).toBeGreaterThan(0);
    }
  });
});
