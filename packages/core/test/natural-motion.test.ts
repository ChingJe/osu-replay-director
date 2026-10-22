import { describe, expect, it } from 'vitest';
import { generateAutoInputs } from '../src/auto/auto.ts';
import { hitVelocity } from '../src/auto/natural/flow.ts';
import { followSlider } from '../src/auto/natural/follow.ts';
import { angleBetween } from '../src/auto/natural/geometry.ts';
import { gapSpans, motionJitter } from '../src/auto/natural/jitter.ts';
import { naturalStyle } from '../src/auto/natural/style.ts';
import { NATURAL_TUNING_DEFAULTS } from '../src/auto/natural/tuning.ts';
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
        expect(progress, label).toBeLessThanOrEqual(NATURAL_TUNING_DEFAULTS.progressCap + 0.02);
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

  it('wobbles less in streams, and not while waiting', () => {
    // Players' paths through a stream flow at an even speed.
    const piece = (t0: number, t1: number, waiting = false) => ({
      t0,
      t1,
      at: (): Vec => [0, 0],
      ...(waiting ? { waiting } : {}),
    });
    const along = (gapReal: number, spacing: number): number =>
      gapSpans([piece(0, gapReal)], gapReal, spacing, 1)[0]![2];
    expect(along(400, 5)).toBe(1);
    expect(along(80, 1)).toBeLessThan(0.5);
    expect(along(80, 2.75)).toBeGreaterThan(along(80, 1));
    expect(along(80, 2.75)).toBeLessThan(1);
    expect(
      gapSpans(
        [piece(0, 50), piece(50, 900, true), piece(900, 1000), piece(1000, 1050)],
        1050,
        5,
        1,
      ),
    ).toEqual([
      [0, 50, 1, 1],
      [900, 1050, 1, 1],
    ]);
    // Across too, though less so.
    const across = gapSpans([piece(0, 80)], 80, 1, 1)[0]![3];
    expect(across).toBeLessThan(1);
    expect(across).toBeGreaterThan(along(80, 1));
  });

  it('grows with the speed, depends only on the time, and is off outside the moves', () => {
    const line =
      (speed: number) =>
      (time: number): Vec => [speed * time, 0];
    const size = (speed: number): number => {
      const jitter = motionJitter(5, 1, line(speed), [[-1e9, 1e9, 1, 1]]);
      let sum = 0;
      for (let t = 0; t < 20000; t += 7) {
        const [x, y] = jitter(t);
        sum += x * x + y * y;
      }
      return Math.sqrt(sum / (20000 / 7));
    };
    expect(size(2)).toBeGreaterThan(1.5 * size(0.5));
    const jitter = motionJitter(5, 1, line(1), [[-1e9, 1e9, 1, 1]]);
    expect(motionJitter(5, 1, line(1), [[-1e9, 1e9, 1, 1]])(1234.5)).toEqual(jitter(1234.5));
    expect(motionJitter(6, 1, line(1), [[-1e9, 1e9, 1, 1]])(1234.5)).not.toEqual(jitter(1234.5));
    expect(motionJitter(5, 1, line(1), [])(1234.5)).toEqual([0, 0]);
    // At rest: nothing (the tremor is separate).
    expect(motionJitter(5, 1, () => [100, 100], [[-1e9, 1e9, 1, 1]])(1234.5)).toEqual([0, 0]);
    // Faded in after leaving and out before the press.
    const move = motionJitter(5, 1, line(1), [[1000, 2000, 1, 1]]);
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
      {
        seed,
        rate: 1,
        style: naturalStyle(seed),
        tuning: NATURAL_TUNING_DEFAULTS,
        run: { radius: R },
      },
      { d: [spacing * R, 0], dt: gap },
      { d: [0, spacing * R], dt: gap },
      7,
    );

  it('leaves a jump nearly straight for the next object, turned a little back the way it came', () => {
    const turnedLeft: number[] = [];
    const back: number[] = [];
    for (let seed = 1; seed <= 30; seed++) {
      const { arrive, leave } = velocities(200, 5, seed);
      // Turned back towards the way in (negative here), never past it, and
      // only a little the other way.
      const off = angleBetween([0, 1], leave);
      expect(off).toBeGreaterThanOrEqual(-Math.PI / 2 - 1e-9);
      expect(off).toBeLessThanOrEqual(Math.PI / 4 + 1e-9);
      back.push(-off);
      turnedLeft.push(Math.abs(angleBetween(arrive, [0, 1])));
    }
    // Players: 4 to 10 degrees that way (median), a few degrees per player.
    back.sort((a, b) => a - b);
    expect(back[15]! * (180 / Math.PI)).toBeGreaterThan(0);
    expect(back[15]! * (180 / Math.PI)).toBeLessThan(15);
    // Part of the way still to turn (a tenth of it or more, median).
    turnedLeft.sort((a, b) => a - b);
    expect(turnedLeft[15]).toBeGreaterThan(0.1 * (Math.PI / 2));
  });

  it('nearly stops where a jump turns back, a sharp cusp rather than a loop', () => {
    // Back and forth between two places 5 radii apart, 200 ms apart.
    const map = makeMap({
      hitObjects: Array.from({ length: 24 }, (_, k) => {
        const x = k % 2 === 0 ? 150 : 330;
        return `${x},200,${1000 + k * 200},1,0`;
      }),
    });
    const legSpeed = 180 / 200;
    const step = 1000 / 60;
    const slowest: number[] = [];
    let loops = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const inputs = generateAutoInputs(map, { cursor: { style: 'natural', seed } });
      expectPerfect(map, inputs);
      const list = moves(inputs);
      const presses = pressesOf(inputs).map((press) => press.input.time);
      for (let k = 1; k + 1 < presses.length; k++) {
        const t0 = presses[k]! - 0.3 * (presses[k]! - presses[k - 1]!);
        const t1 = presses[k]! + 0.3 * (presses[k + 1]! - presses[k]!);
        // The slowest it gets about the hit (60 Hz steps), and how far its
        // heading turns while it still moves at 0.3 of the jumps' speed.
        let least = Number.POSITIVE_INFINITY;
        let curl = 0;
        let heading: number | null = null;
        for (let t = t0; t + step <= t1; t += step) {
          const a = cursorAt(list, t);
          const b = cursorAt(list, t + step);
          const v = Math.hypot(b.x - a.x, b.y - a.y) / step / legSpeed;
          least = Math.min(least, v);
          if (v > 0.3) {
            const h = Math.atan2(b.y - a.y, b.x - a.x);
            if (heading !== null) {
              curl += Math.abs(Math.atan2(Math.sin(h - heading), Math.cos(h - heading)));
            }
            heading = h;
          } else heading = null;
        }
        slowest.push(least);
        if (curl > Math.PI / 6) loops++;
      }
    }
    // Players turning back 160 degrees or more get down to 0.11 of the
    // jumps' speed (median, over maps with their scatter and uneven
    // spacing) and turn while still moving at 9 % of the hits; on this
    // exact back and forth about half that speed and rarely a loop
    // (rounding the turn at speed: 0.09 and 11 %).
    slowest.sort((a, b) => a - b);
    expect(slowest[Math.floor(slowest.length / 2)]).toBeLessThan(0.07);
    expect(loops / slowest.length).toBeLessThan(0.05);
  });

  it('leaves a stream note as it arrives', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { arrive, leave } = velocities(80, 1, seed);
      expect(leave[0]).toBeCloseTo(arrive[0], 9);
      expect(leave[1]).toBeCloseTo(arrive[1], 9);
    }
  });
});

describe("the natural cursor's follow of a slider", () => {
  const R = 36;
  /** A slider of `duration` ms whose ball runs along `path` (time share to position). */
  const contextOf = (seed: number, duration: number, path: (u: number) => Vec): Context => {
    const slider: NaturalObject = {
      kind: 'slider',
      index: 0,
      t: 0,
      end: duration,
      x: path(0)[0],
      y: path(0)[1],
      ex: path(1)[0],
      ey: path(1)[1],
      last: duration - 36,
      checks: [duration / 2, duration - 36, duration - 35],
      slides: 1,
      appear: -1000,
      halfSpins: 0,
    };
    const ballAt = (_k: number, time: number): Vec =>
      path(Math.min(1, Math.max(0, time / duration)));
    return {
      run: {
        radius: R,
        objects: [slider],
        ballAt,
        checkedBallsAt: (k: number, t: number) => [ballAt(k, t)],
      } as unknown as NaturalRun,
      seed,
      rate: 1,
      style: naturalStyle(seed),
      tuning: NATURAL_TUNING_DEFAULTS,
    };
  };
  /** The cursor's path length and its mean and largest distance from the ball (radii). */
  const measure = (seed: number, duration: number, path: (u: number) => Vec) => {
    const context = contextOf(seed, duration, path);
    const piece = followSlider(context, 0, 0, path(0), [0, 0], duration - 35, null);
    let length = 0;
    let sum = 0;
    let most = 0;
    let n = 0;
    let last = piece.at(0);
    for (let t = 0; t <= duration - 35; t += 2) {
      const p = piece.at(t);
      const b = context.run.ballAt(0, t);
      length += Math.hypot(p[0] - last[0], p[1] - last[1]);
      const d = Math.hypot(p[0] - b[0], p[1] - b[1]) / R;
      sum += d;
      most = Math.max(most, d);
      n++;
      last = p;
    }
    return { length: length / R, mean: sum / n, most };
  };

  it('barely moves on a small slider whose ball stays near the head', () => {
    // A circle of 0.4 radii around a point beside the head, in 400 ms:
    // following the ball would be a path of 2.5 radii.
    const ring = (u: number): Vec => [
      256 + 0.4 * R * (1 - Math.cos(2 * Math.PI * u)),
      192 + 0.4 * R * Math.sin(2 * Math.PI * u),
    ];
    for (let seed = 1; seed <= 20; seed++) {
      expect(measure(seed, 400, ring).length, `${seed}`).toBeLessThan(0.5);
    }
  });

  it('trails a long slider at about its slack, never near the edge of the follow area', () => {
    const line = (u: number): Vec => [60 + 400 * u, 192];
    const means: number[] = [];
    for (let seed = 1; seed <= 20; seed++) {
      const { mean, most, length } = measure(seed, 800, line);
      means.push(mean);
      expect(most).toBeLessThan(1.9);
      // It goes along: nearly the ball's way, less the slack.
      expect(length).toBeGreaterThan(400 / R - 2);
    }
    means.sort((a, b) => a - b);
    // Players: 0.44 to 0.62 radii from the ball on long sliders (per player).
    expect(means[10]!).toBeGreaterThan(0.3);
    expect(means[10]!).toBeLessThan(1);
  });
});
