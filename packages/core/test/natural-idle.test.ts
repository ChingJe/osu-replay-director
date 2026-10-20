import { describe, expect, it } from 'vitest';
import { generateAutoInputs } from '../src/auto/auto.ts';
import { PROGRESS_CAP, planGap } from '../src/auto/natural/gaps.ts';
import { STILL_BLEND, idle } from '../src/auto/natural/idle.ts';
import { stateOf, stillWhenStopped, tremor } from '../src/auto/natural/pieces.ts';
import { naturalStyle } from '../src/auto/natural/style.ts';
import type { Context, NaturalRun, Vec } from '../src/auto/natural/types.ts';
import type { CursorMoveInput } from '../src/game/types.ts';
import { cursorAt, moves } from './auto-cursor-checks.ts';
import { makeMap } from './game-helpers.ts';

const STEP = 1000 / 60;

/** Speeds (px/ms) at 60 Hz over [from, to]. */
function speeds(list: readonly CursorMoveInput[], from: number, to: number): number[] {
  const out: number[] = [];
  for (let t = from; t + STEP <= to; t += STEP) {
    const [a, b] = [cursorAt(list, t), cursorAt(list, t + STEP)];
    out.push(Math.hypot(b.x - a.x, b.y - a.y) / STEP);
  }
  return out;
}

/** The velocity's correlation (both axes) `lag` samples apart, at 60 Hz over [from, to]. */
function velocityCorrelation(
  list: readonly CursorMoveInput[],
  from: number,
  to: number,
  lag: number,
): number {
  const vs: Vec[] = [];
  for (let t = from; t + STEP <= to; t += STEP) {
    const [a, b] = [cursorAt(list, t), cursorAt(list, t + STEP)];
    vs.push([b.x - a.x, b.y - a.y]);
  }
  let num = 0;
  let den = 0;
  for (const axis of [0, 1]) {
    const xs = vs.map((v) => v[axis]!);
    const m = xs.reduce((sum, x) => sum + x, 0) / xs.length;
    for (let k = 0; k < xs.length; k++) {
      den += (xs[k]! - m) ** 2;
      if (k + lag < xs.length) num += (xs[k]! - m) * (xs[k + lag]! - m);
    }
  }
  return num / den;
}

/** The heading's turn (radians) from sample to sample at 60 Hz where it moves 0.3 px/ms or more. */
function turns(list: readonly CursorMoveInput[], from: number, to: number): number[] {
  const out: number[] = [];
  let last: number | null = null;
  for (let t = from; t + STEP <= to; t += STEP) {
    const [a, b] = [cursorAt(list, t), cursorAt(list, t + STEP)];
    if (Math.hypot(b.x - a.x, b.y - a.y) < 0.3 * STEP) {
      last = null;
      continue;
    }
    const heading = Math.atan2(b.y - a.y, b.x - a.x);
    if (last !== null)
      out.push(Math.abs(Math.atan2(Math.sin(heading - last), Math.cos(heading - last))));
    last = heading;
  }
  return out;
}

const median = (a: readonly number[]): number => [...a].sort((x, y) => x - y)[a.length >> 1]!;

describe("the natural cursor's waiting", () => {
  // A circle, then the next one 6 s later, 300 px away.
  const map = makeMap({ hitObjects: ['100,192,1000,1,0', '400,192,7000,1,0'] });
  const appear = 7000 - map.difficulty.preempt;

  it('is active now and then, irregularly, quiet in between', () => {
    const active: number[] = [];
    const correlation: number[] = [];
    const turning: number[] = [];
    for (let seed = 1; seed <= 30; seed++) {
      const list = moves(generateAutoInputs(map, { cursor: { style: 'natural', seed } }));
      const v = speeds(list, 1300, appear);
      active.push(v.filter((x) => x >= 0.3).length / v.length);
      correlation.push(velocityCorrelation(list, 1300, appear, 4));
      turning.push(median(turns(list, 1300, appear)));
    }
    // Players: active (0.3 px/ms or more) 0.22 to 0.32 of the time (median);
    // the velocity's correlation four frames on 0.1 to 0.3, and the heading
    // turning 0.1 to 0.25 radians a frame while active (a slow glide or
    // straight flicks: 0.4 to 0.45, and 0.05).
    expect(median(active)).toBeGreaterThan(0.12);
    expect(median(active)).toBeLessThan(0.45);
    expect(median(correlation)).toBeLessThan(0.35);
    expect(median(turning)).toBeGreaterThan(0.07);
  });

  it('varies from player to player (seed to seed) and stays the same for one', () => {
    const activity = Array.from({ length: 40 }, (_, k) => naturalStyle(k + 1).activity);
    const sorted = [...activity].sort((a, b) => a - b);
    // Players' share of the time active: 0.07 to 0.57, 10th to 90th percentile.
    expect(sorted[36]! / sorted[4]!).toBeGreaterThan(2.5);
    expect(naturalStyle(7)).toEqual(naturalStyle(7));
    // About half circle the cursor at all.
    const circlers = Array.from({ length: 200 }, (_, k) => naturalStyle(k + 1).circleShare > 0);
    const share = circlers.filter(Boolean).length / circlers.length;
    expect(share).toBeGreaterThan(0.35);
    expect(share).toBeLessThan(0.65);
  });

  it('stops dead now and then in a long break, and livens up before the next object', () => {
    // A break of 20 s.
    const long = makeMap({ hitObjects: ['100,192,1000,1,0', '400,192,21000,1,0'] });
    const shown = 21000 - long.difficulty.preempt;
    let stopping = 0;
    let first = 0;
    let middle = 0;
    let last = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const list = moves(generateAutoInputs(long, { cursor: { style: 'natural', seed } }));
      // Exactly the same spot for 300 ms or more.
      let since = list[0]!;
      let longest = 0;
      for (const move of list) {
        if (move.time < 1100 || move.time > shown) continue;
        if (move.x !== since.x || move.y !== since.y) since = move;
        longest = Math.max(longest, move.time - since.time);
      }
      if (longest >= 300) stopping++;
      const share = (from: number, to: number): number =>
        speeds(list, from, to).filter((x) => x >= 0.3).length / ((to - from) / STEP);
      first += share(1000, 1500);
      middle += share(5000, shown - 2000);
      last += share(shown - 1000, shown);
    }
    // Players: in waits of 10 s or more, runs of the same position of 0.7 s
    // (median); about half the players often; active 0.59 of the first half
    // second, about a quarter after that, 0.33 in the last second.
    expect(stopping).toBeGreaterThanOrEqual(10);
    expect(first).toBeGreaterThan(1.3 * middle);
    expect(last).toBeGreaterThan(middle);
  });

  it('sets off part of the way soon after leaving, never past the cap', () => {
    const early: number[] = [];
    for (let seed = 1; seed <= 60; seed++) {
      const list = moves(generateAutoInputs(map, { cursor: { style: 'natural', seed } }));
      const d0 = 300;
      let most = Number.NEGATIVE_INFINITY;
      for (const move of list) {
        if (move.time < 1000 || move.time > appear) continue;
        most = Math.max(most, (d0 - Math.hypot(400 - move.x, 192 - move.y)) / d0);
      }
      // The cap, and the tremor (a few px).
      expect(most, `seed ${seed}`).toBeLessThanOrEqual(PROGRESS_CAP + 0.03);
      const at = cursorAt(list, 2000);
      early.push((d0 - Math.hypot(400 - at.x, 192 - at.y)) / d0);
    }
    // Players: 43 % of the way when it appears (median), set off early.
    expect(median(early)).toBeGreaterThan(0.2);
  });

  it('does not rest on the cap or move along it', () => {
    // The next circle 300 px away, 2, 3 and 7 s later.
    let hugging = 0;
    for (const gapMs of [2000, 3000, 7000]) {
      const map = makeMap({ hitObjects: ['100,192,1000,1,0', `400,192,${1000 + gapMs},1,0`] });
      const shown = 1000 + gapMs - map.difficulty.preempt;
      for (let seed = 1; seed <= 100; seed++) {
        const list = moves(generateAutoInputs(map, { cursor: { style: 'natural', seed } }));
        const start = cursorAt(list, 1000);
        const d0 = Math.hypot(400 - start.x, 192 - start.y);
        let frames = 0;
        let along = 0;
        for (let k = 1; k < list.length; k++) {
          const [q, m] = [list[k - 1]!, list[k]!];
          if (m.time < 1300 || m.time > shown) continue;
          frames++;
          const progress = (d0 - Math.hypot(400 - m.x, 192 - m.y)) / d0;
          // Moving within a few px of the cap's line.
          if (progress > PROGRESS_CAP - 0.025 && (m.x !== q.x || m.y !== q.y)) along++;
        }
        if (along / frames > 0.3) hugging++;
      }
    }
    // Resting on the line (or sliding along it) kept 6 to 12 % of the
    // seeds moving along it for over 30 % of the wait.
    expect(hugging).toBeLessThanOrEqual(3);
  });

  it('keeps every point within the allowed area, by its edges too', () => {
    // Very active, mostly circling, from by a corner and by an edge of an
    // area like the playfield cut by the cap (x at most 300).
    const limit = (q: Vec): Vec => [
      Math.min(300, Math.max(0, q[0])),
      Math.min(384, Math.max(0, q[1])),
    ];
    for (let seed = 1; seed <= 20; seed++) {
      const context: Context = {
        run: { radius: 36 } as NaturalRun,
        seed,
        rate: 1,
        style: { ...naturalStyle(seed), activity: 4, circleShare: 0.9 },
      };
      for (const start of [
        [12, 12],
        [290, 200],
      ] as Vec[]) {
        const piece = idle(context, {
          from: { t: 0, p: start, v: [0, 0] },
          t1: 8000,
          key: 3,
          stream: 0,
          home: null,
          limit,
          calm: false,
          appear: 8000,
        });
        for (let t = 0; t <= 8000; t += 0.5) {
          const q = piece.at(t);
          const off = Math.hypot(limit(q)[0] - q[0], limit(q)[1] - q[1]);
          expect(off, `seed ${seed} from ${start} at ${t}`).toBeLessThan(1e-9);
        }
      }
    }
  });

  it('stops against the edge of the allowed area, not sliding along it', () => {
    // An area cut at x = 300 (like the cap); very active, from by the edge.
    const limit = (q: Vec): Vec => [
      Math.min(300, Math.max(0, q[0])),
      Math.min(384, Math.max(0, q[1])),
    ];
    let path = 0;
    let atEdge = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const context: Context = {
        run: { radius: 36 } as NaturalRun,
        seed,
        rate: 1,
        style: { ...naturalStyle(seed), activity: 4 },
      };
      const piece = idle(context, {
        from: { t: 0, p: [290, 192], v: [0, 0] },
        t1: 6000,
        key: 3,
        stream: 0,
        home: [295, 192],
        limit,
        calm: false,
        appear: 6000,
      });
      let last = piece.at(0);
      for (let t = 5; t <= 6000; t += 5) {
        const q = piece.at(t);
        const step = Math.hypot(q[0] - last[0], q[1] - last[1]);
        path += step;
        if (q[0] > 299.99 && last[0] > 299.99) atEdge += step;
        last = q;
      }
    }
    // Sliding along the edge: about a tenth of the way (stopping: 0.2 %).
    expect(atEdge / path).toBeLessThan(0.05);
  });

  it('circles the way round of the player (the seed)', () => {
    let agree = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const style = { ...naturalStyle(seed), activity: 2, circleShare: 0.8 };
      const context: Context = { run: { radius: 36 } as NaturalRun, seed, rate: 1, style };
      const piece = idle(context, {
        from: { t: 0, p: [256, 192], v: [0, 0] },
        t1: 10000,
        key: 5,
        stream: 0,
        home: null,
        limit: (q) => q,
        calm: false,
        appear: 10000,
      });
      // The heading's total turn (screen y down: anticlockwise on screen is negative).
      let turn = 0;
      let heading: number | null = null;
      let at = piece.at(0);
      for (let t = 10; t <= 10000; t += 10) {
        const q = piece.at(t);
        const [dx, dy] = [q[0] - at[0], q[1] - at[1]];
        at = q;
        if (Math.hypot(dx, dy) < 2) continue;
        const next = Math.atan2(dy, dx);
        if (heading !== null)
          turn += Math.atan2(Math.sin(next - heading), Math.cos(next - heading));
        heading = next;
      }
      if (turn < 0 === style.circleCcw) agree++;
    }
    expect(agree).toBeGreaterThanOrEqual(11);
  });

  it('never moves away from an object that is near', () => {
    // The next circle 30 px away, 4 s later.
    const near = makeMap({ hitObjects: ['200,200,1000,1,0', '230,200,5000,1,0'] });
    for (let seed = 1; seed <= 20; seed++) {
      const list = moves(generateAutoInputs(near, { cursor: { style: 'natural', seed } }));
      const start = cursorAt(list, 1000);
      const reach = Math.max(
        Math.hypot(230 - start.x, 200 - start.y),
        0.5 * near.difficulty.radius,
      );
      for (const move of list) {
        if (move.time < 1100 || move.time > 4000) continue;
        // The tremor and the wobble (a few px) aside.
        expect(Math.hypot(230 - move.x, 200 - move.y), `seed ${seed} at ${move.time}`).toBeLessThan(
          reach + 8,
        );
      }
    }
  });
});

describe("the natural cursor's jumps by player", () => {
  it('bow by their direction on screen, each player their own way', () => {
    // Jumps of 200 px in eight directions, 300 ms apart, out from the
    // centre and back.
    const hitObjects: string[] = [];
    let t = 1000;
    for (let round = 0; round < 6; round++) {
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        hitObjects.push(`256,192,${t},1,0`);
        hitObjects.push(
          `${Math.round(256 + 150 * Math.cos(a))},${Math.round(192 + 150 * Math.sin(a))},${t + 300},1,0`,
        );
        t += 600;
      }
    }
    const map = makeMap({ hitObjects });
    const presses = (inputs: ReturnType<typeof generateAutoInputs>): number[] =>
      inputs.flatMap((input) => (input.type === 'press' ? [input.time] : []));
    let agree = 0;
    const seeds = Array.from({ length: 16 }, (_, k) => k + 1);
    for (const seed of seeds) {
      const inputs = generateAutoInputs(map, { cursor: { style: 'natural', seed } });
      const list = moves(inputs);
      const times = presses(inputs);
      // Mean signed bow (left of the motion, y down) of the moves out, by direction.
      const byDir = new Array(8).fill(0);
      for (let m = 0; m + 1 < times.length; m += 2) {
        const k = (m / 2) % 8;
        const a = cursorAt(list, times[m]!);
        const b = cursorAt(list, times[m + 1]!);
        const [dx, dy] = [b.x - a.x, b.y - a.y];
        const L = Math.hypot(dx, dy);
        let most = 0;
        for (let u = times[m]!; u <= times[m + 1]!; u += 4) {
          const q = cursorAt(list, u);
          const side = (-(q.x - a.x) * dy + (q.y - a.y) * dx) / (L * L);
          if (Math.abs(side) > Math.abs(most)) most = side;
        }
        byDir[k] += most / 6;
      }
      const style = naturalStyle(seed);
      const expected = byDir.map(
        (_, k) => style.pivotAmp * Math.cos((k * Math.PI) / 4 - style.pivotPhase),
      );
      const centred = byDir.map((x) => x - byDir.reduce((s, y) => s + y, 0) / 8);
      const dot = centred.reduce((s, x, k) => s + x * expected[k]!, 0);
      if (dot > 0) agree++;
    }
    // The bows follow each seed's own direction (the move to move spread aside).
    expect(agree).toBeGreaterThanOrEqual(13);
  });
});

describe("the natural cursor's stops", () => {
  it('end in time for the tremor to come back before the wait ends', () => {
    let spans = 0;
    for (const rate of [1, 1.5]) {
      for (let seed = 1; seed <= 30; seed++) {
        const style = { ...naturalStyle(seed), activity: 0.5, liftShare: 1 };
        const context: Context = { run: { radius: 36 } as NaturalRun, seed, rate, style };
        const t1 = 1000 + 37 * seed;
        const piece = idle(context, {
          from: { t: 0, p: [256, 192], v: [0, 0] },
          t1,
          key: seed,
          stream: 0,
          home: null,
          limit: (q) => q,
          calm: false,
          appear: t1,
        });
        for (const [a, b] of piece.still ?? []) {
          spans++;
          expect(a).toBeGreaterThanOrEqual(0);
          expect(b).toBeLessThanOrEqual(t1 - STILL_BLEND * rate + 1e-9);
        }
      }
    }
    expect(spans).toBeGreaterThan(30);
  });

  it('stay exactly still, then bring the tremor back without a jump', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const shake = tremor(seed, 1);
      const offset = stillWhenStopped([[1000 + 13 * seed, 2000 + 29 * seed]], shake, STILL_BLEND);
      const frozen = offset(1000 + 13 * seed);
      expect(offset(1500 + 20 * seed)).toEqual(frozen);
      expect(offset(500)).toEqual(shake(500));
      expect(offset(4000)).toEqual(shake(4000));
      let worst = 0;
      for (let t = 0; t < 4000; t += 1) {
        const [a, b] = [offset(t), offset(t + 1)];
        worst = Math.max(worst, Math.hypot(b[0] - a[0], b[1] - a[1]));
      }
      // The tremor itself moves under 0.1 px a ms; coming straight back: up to about 4 px at once.
      expect(worst).toBeLessThan(0.15);
    }
  });
  it('hold, back to back, the tremor as it was shown when each stop began', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const shake = tremor(seed, 1);
      // The second stop begins while the tremor is on its way back from the first.
      const spans: [number, number][] = [
        [1000, 1400 + 7 * seed],
        [1440 + 7 * seed, 1800 + 7 * seed],
        [1830 + 7 * seed, 2100 + 7 * seed],
      ];
      const offset = stillWhenStopped(spans, shake, STILL_BLEND);
      let worst = 0;
      for (let t = 500; t < 3000; t += 0.5) {
        const [a, b] = [offset(t), offset(t + 0.5)];
        worst = Math.max(worst, Math.hypot(b[0] - a[0], b[1] - a[1]));
      }
      expect(worst).toBeLessThan(0.1);
      expect(offset(1600 + 7 * seed)).toEqual(offset(1440 + 7 * seed));
    }
  });
});

describe("the natural cursor's way between objects", () => {
  /** A context for the gap and wait planners alone. */
  const contextOf = (seed: number, style = {}): Context => ({
    run: { radius: 36 } as NaturalRun,
    seed,
    rate: 1,
    style: { ...naturalStyle(seed), ...style },
  });
  const playfield = (q: Vec): Vec => [
    Math.min(512, Math.max(0, q[0])),
    Math.min(384, Math.max(0, q[1])),
  ];

  it('coasts on after a hit at part of its speed, at most a fixed speed', () => {
    const speeds = [0.5, 1, 3].map((speed) => {
      const [coast] = planGap(contextOf(3), {
        exit: { t: 0, p: [100, 192], v: [speed, 0] },
        hit: { t: 2000, p: [400, 192], v: [0, 0] },
        centre: [400, 192],
        appear: 0,
        key: 4,
      });
      const v = stateOf(coast!, coast!.t1).v;
      return Math.hypot(v[0], v[1]);
    });
    // 0.4 of the speed, at most 0.6 px/ms.
    expect(speeds[0]).toBeCloseTo(0.2, 2);
    expect(speeds[1]).toBeCloseTo(0.4, 2);
    expect(speeds[2]).toBeCloseTo(0.6, 2);
  });

  /** The pieces of a gap from (100, 192), left at `v`, to `way` px further right `gap` ms later. */
  const gapPieces = (seed: number, way: number, gap: number, v: Vec) =>
    planGap(contextOf(seed), {
      exit: { t: 0, p: [100, 192], v },
      hit: { t: gap, p: [100 + way, 192], v: [0, 0] },
      centre: [100 + way, 192],
      appear: 0,
      key: 4,
    });

  it('takes a short way slowly over most of a long gap, a long one quickly', () => {
    for (let seed = 1; seed <= 10; seed++) {
      // The last move (before settling onto the press), in a 1.5 s gap.
      const moveOf = (way: number): number => {
        const pieces = gapPieces(seed, way, 1500, [1, 0]);
        const move = pieces[pieces.length - 2]!;
        return move.t1 - move.t0;
      };
      expect(moveOf(2 * 36)).toBeGreaterThan(600);
      expect(moveOf(6 * 36)).toBeLessThan(300);
    }
  });

  it('hardly coasts on before a short way, and coasts at most a share of the way', () => {
    const coasts: number[] = [];
    for (let seed = 1; seed <= 30; seed++) {
      // Before a short way: the shortest coast.
      const [short] = gapPieces(seed, 2 * 36, 1500, [1, 0]);
      expect(short!.t1 - short!.t0).toBeCloseTo(10, 6);
      // Before a longer one, a coast of its own length, at most a fifth of the way.
      const [coast] = gapPieces(seed, 4 * 36, 1500, [3, 0]);
      coasts.push(coast!.t1 - coast!.t0);
      const end = coast!.at(coast!.t1);
      expect(Math.hypot(end[0] - 100, end[1] - 192)).toBeLessThanOrEqual(0.2 * 4 * 36 + 1e-6);
    }
    expect(Math.max(...coasts)).toBeGreaterThan(30);
  });

  it('pauses now and then before setting off when it leaves nearly still', () => {
    /**
     * Share of the seeds that pause first. A pause has no drive or noise, so
     * every seed that pauses is at the same place 15 ms in (the speed it
     * left with dying away); the others each go their own way.
     */
    const paused = (v: Vec): number => {
      const places = new Map<string, number>();
      for (let seed = 1; seed <= 200; seed++) {
        const wait = idle(contextOf(seed), {
          from: { t: 0, p: [200, 192], v },
          t1: 1000,
          key: 5,
          stream: 0,
          home: null,
          limit: playfield,
          calm: false,
          appear: 5000,
        });
        const place = wait
          .at(15)
          .map((x) => x.toFixed(6))
          .join();
        places.set(place, (places.get(place) ?? 0) + 1);
      }
      return Math.max(...places.values()) / 200;
    };
    // 40 % pause (most of them longer than 15 ms) when leaving slower than
    // 0.15 px per ms; none when leaving faster.
    for (const v of [
      [0, 0],
      [0.1, 0],
      [0, -0.14],
    ] as Vec[]) {
      expect(paused(v)).toBeGreaterThan(0.25);
      expect(paused(v)).toBeLessThan(0.5);
    }
    for (const v of [
      [0.16, 0],
      [0, 0.3],
      [0.5, 0],
    ] as Vec[])
      expect(paused(v)).toBeLessThan(0.02);
  });

  it('livens up in the last seconds before the next object appears after a long wait', () => {
    let middle = 0;
    let last = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const style = { activity: 1, liftShare: 0, circleShare: 0 };
      const piece = idle(contextOf(seed, style), {
        from: { t: 0, p: [256, 192], v: [0, 0] },
        t1: 10000,
        key: 2,
        stream: 0,
        home: null,
        limit: playfield,
        calm: false,
        appear: 10000,
      });
      const active = (from: number, to: number): number => {
        let moving = 0;
        let all = 0;
        for (let t = from; t < to; t += STEP) {
          const [a, b] = [piece.at(t), piece.at(t + STEP)];
          all++;
          if (Math.hypot(b[0] - a[0], b[1] - a[1]) / STEP >= 0.3) moving++;
        }
        return moving / all;
      };
      middle += active(4000, 8000);
      last += active(8600, 9900);
    }
    // About 1.7 times as active (players: 0.33 of the last second against
    // about a quarter); without livening up, 1.2.
    expect(last).toBeGreaterThan(1.5 * middle);
  });

  it('leaves out a wait off the playfield that is too short to come back unhurried', () => {
    const plan = (gap: number) =>
      planGap(contextOf(3), {
        exit: { t: 0, p: [-150, 100], v: [0, 0] },
        hit: { t: gap, p: [60, 100], v: [0, 0] },
        centre: [60, 100],
        appear: -1000,
        key: 4,
      });
    expect(plan(400).some((piece) => piece.waiting)).toBe(false);
    expect(plan(1500).some((piece) => piece.waiting)).toBe(true);
  });

  it('comes back to the allowed area no faster than a quick move when the wait is short', () => {
    // 200 px off, 100 ms to wait: a quick move (peak 3 px/ms) gets 160 px.
    const piece = idle(contextOf(3), {
      from: { t: 0, p: [-200, 192], v: [0, 0] },
      t1: 100,
      key: 1,
      stream: 0,
      home: null,
      limit: playfield,
      calm: false,
      appear: 100,
    });
    let fastest = 0;
    for (let t = 0; t < 100; t++) {
      const [a, b] = [piece.at(t), piece.at(t + 1)];
      fastest = Math.max(fastest, Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    expect(fastest).toBeLessThan(3.02);
    expect(piece.at(100)[0]).toBeCloseTo(-40, 0);
  });
});
