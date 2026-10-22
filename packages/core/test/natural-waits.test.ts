import { describe, expect, it } from 'vitest';
import { generateAutoInputs } from '../src/auto/auto.ts';
import { EDGE_MARGIN, farArea, inArea, nearArea, openArea } from '../src/auto/natural/area.ts';
import type { Area } from '../src/auto/natural/area.ts';
import { NATURAL_TUNING_DEFAULTS } from '../src/auto/natural/tuning.ts';
import { stillWhenStopped, tremor } from '../src/auto/natural/pieces.ts';
import { table } from '../src/auto/natural/interpolate.ts';
import { naturalStyle } from '../src/auto/natural/style.ts';
import { waitDraws } from '../src/auto/natural/waits/draws.ts';
import { WAIT_KINDS } from '../src/auto/natural/waits/kinds.ts';
import type { WaitKind } from '../src/auto/natural/waits/kinds.ts';
import { STILL_BLEND } from '../src/auto/natural/waits/lift.ts';
import { STEP } from '../src/auto/natural/waits/settle.ts';
import { planWait } from '../src/auto/natural/waits/plan.ts';
import type { WaitSpec } from '../src/auto/natural/waits/plan.ts';
import type { Context, NaturalRun, Piece, Vec } from '../src/auto/natural/types.ts';
import { cursorAt, moves } from './auto-cursor-checks.ts';
import { makeMap } from './game-helpers.ts';
import { pressesOf } from './auto-measure.ts';

const R = 36;
const PROGRESS_CAP = NATURAL_TUNING_DEFAULTS.progressCap;

/** A context for the wait planner alone. */
function contextOf(
  seed: number,
  style: Partial<ReturnType<typeof naturalStyle>> = {},
  rate = 1,
): Context {
  return {
    run: { radius: R } as NaturalRun,
    seed,
    rate,
    style: { ...naturalStyle(seed), ...style },
    tuning: NATURAL_TUNING_DEFAULTS,
  };
}

/** A wait of `length` real ms from `p` at `v` (px per ms) in `area`. */
function wait(
  seed: number,
  spec: Partial<WaitSpec> & { area: Area; length: number; p: Vec; v?: Vec },
  style: Partial<ReturnType<typeof naturalStyle>> = {},
): { piece: Piece; kind: WaitKind } {
  return planWait(contextOf(seed, style), {
    from: { t: 0, p: spec.p, v: spec.v ?? [0, 0] },
    t1: spec.length,
    key: seed,
    stream: 0,
    area: spec.area,
    home: spec.home ?? null,
    lengthReal: spec.lengthReal ?? spec.length,
    distanceR: spec.distanceR ?? 6,
  });
}

/** Positions every `step` ms over the piece. */
function track(piece: Piece, step = 1): Vec[] {
  const out: Vec[] = [];
  for (let t = piece.t0; t <= piece.t1; t += step) out.push(piece.at(t));
  return out;
}

/**
 * Players' fastest wait sub-movements (97th percentile of the peak speed,
 * px/ms) by their length (px, the middle of each bin measured), linear in
 * between: longer moves may be faster.
 */
const PEAK_LIMIT: readonly [number, number][] = [
  [7.5, 0.39],
  [15, 0.41],
  [30, 0.8],
  [60, 1.06],
  [120, 2.15],
  [240, 2.93],
  [500, 5.96],
];
const limitFor = (length: number): number => table(PEAK_LIMIT, length);

/**
 * Sub-movements of a track sampled at 60 Hz (as players' are measured):
 * runs moving 0.08 px/ms or more that reach 0.25 px/ms, with their path's
 * length (px) and peak speed.
 */
function bursts(points: readonly Vec[]): { length: number; peak: number }[] {
  const frame = 1000 / 60;
  const speed = points
    .slice(1)
    .map((p, k) => Math.hypot(p[0] - points[k]![0], p[1] - points[k]![1]) / frame);
  const out: { length: number; peak: number }[] = [];
  let k = 0;
  while (k < speed.length) {
    if (speed[k]! < 0.08) {
      k++;
      continue;
    }
    let peak = 0;
    let length = 0;
    while (k < speed.length && speed[k]! >= 0.08) {
      peak = Math.max(peak, speed[k]!);
      length += speed[k++]! * frame;
    }
    if (peak >= 0.25) out.push({ length, peak });
  }
  return out;
}

const centreArea = farArea([100, 192], [420, 192], PROGRESS_CAP, Infinity);

describe("the natural cursor's waits", () => {
  it('keep one kind each, about as common as players make it by the length of the wait', () => {
    const count = (length: number): Record<WaitKind, number> => {
      const counts = { stay: 0, shift: 0, glide: 0, restless: 0 };
      for (let seed = 1; seed <= 400; seed++) {
        const { kind } = wait(
          seed,
          { area: centreArea, length, p: [100, 192], home: [250, 192] },
          {
            waitBias: [0, 0, 0, 0],
          },
        );
        counts[kind]++;
      }
      return counts;
    };
    // Players, 5 radii or more away: mostly gliding in short waits,
    // restless in long ones.
    const short = count(500);
    expect(short.glide / 400).toBeGreaterThan(0.6);
    const long = count(4000);
    expect(long.restless / 400).toBeGreaterThan(0.65);
    expect(long.glide / 400).toBeLessThan(0.1);
  });

  it('differ in their mix from player to player (seed to seed)', () => {
    const shares = [1, 2, 3, 4, 5, 6].map((style) => {
      let restless = 0;
      for (let key = 1; key <= 200; key++) {
        const kind = planWait(contextOf(style), {
          from: { t: 0, p: [100, 192], v: [0, 0] },
          t1: 1500,
          key,
          stream: 0,
          area: centreArea,
          home: [250, 192],
          lengthReal: 1500,
          distanceR: 9,
        }).kind;
        if (kind === 'restless') restless++;
      }
      return restless / 200;
    });
    expect(Math.max(...shares) - Math.min(...shares)).toBeGreaterThan(0.15);
  });

  it('keep mostly still between a few moves unless restless', () => {
    // The share of the time after the first move (well under a second here)
    // moving at more than 0.3 px/ms, by kind.
    const active: Record<WaitKind, number[]> = { stay: [], shift: [], glide: [], restless: [] };
    for (let seed = 1; seed <= 300; seed++) {
      const { piece, kind } = wait(seed, {
        area: centreArea,
        length: 3000,
        p: [100, 192],
        home: [250, 192],
      });
      const points = track(piece, 5).slice(240);
      let moving = 0;
      for (let k = 1; k < points.length; k++) {
        const [a, b] = [points[k - 1]!, points[k]!];
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) / 5 > 0.3) moving++;
      }
      active[kind].push(moving / (points.length - 1));
    }
    const median = (values: number[]): number =>
      [...values].sort((x, y) => x - y)[Math.floor(values.length / 2)]!;
    for (const kind of ['stay', 'shift', 'glide'] as const) {
      expect(active[kind].length, kind).toBeGreaterThan(5);
      expect(median(active[kind]), kind).toBeLessThan(0.15);
    }
    expect(median(active.restless)).toBeGreaterThan(0.3);
  });

  it('are straight between their samples, so the bounds below need checking only there', () => {
    // The bound checks sample every STEP ms; they hold for the whole path only while it is a
    // straight line between those samples.
    const starts: [Vec, Vec][] = [
      [
        [15, 192],
        [-1.5, 0],
      ],
      [
        [256, 192],
        [3, 0],
      ],
    ];
    for (const [p, v] of starts) {
      for (let seed = 1; seed <= 3; seed++) {
        for (const length of [300, 1200, 5000]) {
          const { piece } = wait(
            seed,
            { area: openArea(), length, p, v, lengthReal: length },
            { activity: 3, restSize: 3 },
          );
          let worst = 0;
          for (let t = piece.t0; t + STEP <= piece.t1; t += STEP) {
            const a = piece.at(t);
            const b = piece.at(t + STEP);
            for (const u of [0.25, 0.5, 0.75]) {
              const q = piece.at(t + u * STEP);
              worst = Math.max(
                worst,
                Math.hypot(q[0] - (a[0] + (b[0] - a[0]) * u), q[1] - (a[1] + (b[1] - a[1]) * u)),
              );
            }
          }
          expect(worst, `${p} ${seed} ${length}`).toBeLessThan(1e-9);
        }
      }
    }
  });

  it('never come near the playfield edge, wherever they start and however fast towards it', () => {
    const starts: [Vec, Vec][] = [
      [
        [15, 192],
        [-1.5, 0],
      ],
      [
        [500, 20],
        [1, -1],
      ],
      [
        [256, 380],
        [0, 2],
      ],
      [
        [256, 192],
        [3, 0],
      ],
      [
        [12, 12],
        [-1, -1],
      ],
    ];
    for (const [p, v] of starts) {
      for (let seed = 1; seed <= 60; seed++) {
        for (const length of [300, 1200, 5000]) {
          const area = openArea();
          const { piece } = wait(
            seed,
            { area, length, p, v, lengthReal: length },
            { activity: 3, restSize: 3 },
          );
          const start = Math.min(p[0], 512 - p[0], p[1], 384 - p[1]);
          // The path is straight between its samples (every STEP ms from the start, at rate 1)
          // and the distance to the nearest edge is concave along a straight line, so the
          // closest the path comes to an edge is at a sample: checking those checks it all.
          let closest = Number.POSITIVE_INFINITY;
          for (const q of track(piece, STEP)) {
            closest = Math.min(closest, q[0], 512 - q[0], q[1], 384 - q[1]);
          }
          expect(closest, `${p} ${seed} ${length}`).toBeGreaterThanOrEqual(
            Math.min(start, EDGE_MARGIN) - 1e-6,
          );
        }
      }
    }
  });

  it('never get past the cap before the next object, nor further from a near one', () => {
    const origin: Vec = [100, 192];
    const centre: Vec = [420, 192];
    for (let seed = 1; seed <= 200; seed++) {
      // Heading for a spot past the cap, moving fast that way.
      const far = farArea(origin, centre, PROGRESS_CAP, Infinity);
      const { piece } = wait(
        seed,
        { area: far, length: 3000, p: origin, v: [1.5, 0.3], home: [380, 192] },
        { activity: 3, restSize: 3 },
      );
      // Checked at the samples, where the path's extremes are (it is straight between them).
      let furthest = Number.NEGATIVE_INFINITY;
      for (const q of track(piece, STEP)) {
        furthest = Math.max(furthest, (q[0] - origin[0]) / (centre[0] - origin[0]));
      }
      expect(furthest, `${seed}`).toBeLessThanOrEqual(PROGRESS_CAP + 1e-9);
      const objectAt: Vec = [300, 200];
      const near = nearArea(objectAt, 1.5 * R);
      const start: Vec = [300 - 1.5 * R, 200];
      const n = wait(
        seed,
        { area: near, length: 2000, p: start, v: [-1, 0], distanceR: 1.5 },
        { activity: 3 },
      );
      let away = 0;
      for (const q of track(n.piece, STEP)) {
        away = Math.max(away, Math.hypot(q[0] - objectAt[0], q[1] - objectAt[1]));
      }
      expect(away, `${seed}`).toBeLessThanOrEqual(1.5 * R + 1e-6);
    }
  });

  it('move in smooth sub-movements no faster than players for their length', () => {
    let checked = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const { piece } = wait(seed, {
        area: centreArea,
        length: 5000,
        p: [140, 192],
        home: [250, 192],
      });
      const points = track(piece, 1);
      for (const b of bursts(track(piece, 1000 / 60))) {
        checked++;
        expect(b.peak, `${seed}: ${b.length.toFixed(1)} px`).toBeLessThanOrEqual(
          limitFor(b.length),
        );
      }
      // Smooth speed: the acceleration (px/ms², over 2 ms) stays within a
      // hand's (players' waits: 0.02 at the 90th percentile, 0.08 at the 99th).
      for (let k = 4; k < points.length; k += 2) {
        const [a, b, c] = [points[k - 4]!, points[k - 2]!, points[k]!];
        expect(Math.hypot(c[0] - 2 * b[0] + a[0], c[1] - 2 * b[1] + a[1]) / 4).toBeLessThan(0.08);
      }
    }
    expect(checked).toBeGreaterThan(300);
  });

  it('carry on from the hit without a jump in the velocity', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const v: Vec = [0.8, -0.4];
      const { piece } = wait(seed, {
        area: centreArea,
        length: 1500,
        p: [140, 192],
        v,
        home: [250, 192],
      });
      const a = piece.at(0);
      const b = piece.at(1);
      expect(Math.hypot(b[0] - a[0] - v[0], b[1] - a[1] - v[1]), `${seed}`).toBeLessThan(0.05);
    }
  });

  it('stop dead now and then, the stops ending in time for the tremor to come back', () => {
    let spans = 0;
    for (const rate of [1, 1.5]) {
      for (let seed = 1; seed <= 30; seed++) {
        const t1 = 3000 + 37 * seed;
        const { piece } = planWait(contextOf(seed, { liftShare: 1 }, rate), {
          from: { t: 0, p: [256, 192], v: [0, 0] },
          t1,
          key: seed,
          stream: 0,
          area: openArea(),
          home: null,
          lengthReal: t1 / rate,
          distanceR: 6,
        });
        for (const [a, b] of piece.still ?? []) {
          spans++;
          expect(a).toBeGreaterThanOrEqual(0);
          expect(b).toBeLessThanOrEqual(t1 - STILL_BLEND * rate + 1e-9);
          // Exactly still in them.
          expect(piece.at(a)).toEqual(piece.at(b));
          expect(piece.at((a + b) / 2)).toEqual(piece.at(a));
        }
      }
    }
    expect(spans).toBeGreaterThan(30);
  });

  it('are kept in the areas they are given, by every kind', () => {
    const kinds = new Set<WaitKind>();
    for (let seed = 1; seed <= 300; seed++) {
      const area = farArea([60, 60], [460, 330], PROGRESS_CAP, Infinity);
      const length = [500, 1500, 6000][seed % 3]!;
      const { piece, kind } = wait(seed, { area, length, p: [60, 60], home: [200, 150] });
      kinds.add(kind);
      for (const q of track(piece, 2).slice(Math.ceil(800 / 2))) {
        expect(inArea(area, q, -1e-6), `${seed} ${kind}`).toBe(true);
      }
    }
    expect([...kinds].sort()).toEqual([...WAIT_KINDS].sort());
  });
});

describe("the natural cursor's waits in a map", () => {
  it('keep clear of the edges while waiting between objects at the edges', () => {
    // Circles at the playfield's edges and corners, 2 s apart.
    const spots = ['0,0', '512,0', '512,384', '0,384', '256,0', '512,192', '256,384', '0,192'];
    const map = makeMap({
      hitObjects: Array.from({ length: 24 }, (_, k) => `${spots[k % 8]},${1000 + k * 2000},1,0`),
    });
    for (let seed = 1; seed <= 8; seed++) {
      const inputs = generateAutoInputs(map, { cursor: { style: 'natural', seed } });
      const list = moves(inputs);
      const presses = pressesOf(inputs).map((press) => press.input.time);
      for (let k = 1; k < presses.length; k++) {
        // The middle of each gap: well after the hit, before the last move.
        for (let t = presses[k - 1]! + 600; t < presses[k]! - 700; t += 10) {
          const q = cursorAt(list, t);
          const edge = Math.min(q.x, 512 - q.x, q.y, 384 - q.y);
          // The tremor reaches about 3 px.
          expect(edge, `${seed} ${k} ${t}`).toBeGreaterThan(EDGE_MARGIN - 4);
        }
      }
    }
  });
});

describe("the natural cursor's stops", () => {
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

describe('the natural cursor by an object about two radii away', () => {
  it('never moves away from it, whether the object is judged near or far', () => {
    // Chains of circles and short sliders, each object 1.9 to 2.1 radii
    // from where the one before ends, 2.5 s apart: each appears when the
    // cursor is already about two radii from it.
    const R = makeMap({ hitObjects: [] }).difficulty.radius;
    let worst = 0;
    let waits = 0;
    for (const [chain, d] of [1.9, 1.95, 2, 2.05, 2.1].entries()) {
      let x = 256;
      let y = 192;
      let angle = chain;
      const step = (length: number): [number, number] => {
        // Turn on until the step stays well inside the playfield.
        for (let k = 0; k < 16; k++) {
          const nx = x + Math.cos(angle) * length;
          const ny = y + Math.sin(angle) * length;
          if (nx > 40 && nx < 472 && ny > 40 && ny < 344) return [nx, ny];
          angle += 0.9;
        }
        return [256, 192];
      };
      const hitObjects: string[] = [];
      let time = 1000;
      for (let k = 0; k < 24; k++) {
        if (k % 3 === 2) {
          // A short slider: the next object counts from its end.
          const [ex, ey] = step(50);
          hitObjects.push(
            `${Math.round(x)},${Math.round(y)},${time},2,0,L|${Math.round(ex)}:${Math.round(ey)},1,50`,
          );
          [x, y] = [ex, ey];
          time += 600;
        } else {
          hitObjects.push(`${Math.round(x)},${Math.round(y)},${time},1,0`);
        }
        angle += 1.3;
        [x, y] = step(d * R);
        time += 2500;
      }
      const map = makeMap({ ar: 9, hitObjects });
      for (let seed = 1; seed <= 8; seed++) {
        const list = moves(generateAutoInputs(map, { cursor: { style: 'natural', seed } }));
        for (let k = 1; k < map.hitObjects.length; k++) {
          const before = map.hitObjects[k - 1]!;
          const object = map.hitObjects[k]!;
          const done = before.kind === 'circle' ? before.time : before.endTime;
          const appear = object.time - map.difficulty.preempt;
          const c = object.stackedPosition;
          const distance = (t: number): number => {
            const q = cursorAt(list, t);
            return Math.hypot(q.x - c.x, q.y - c.y) / R;
          };
          const start = distance(done);
          let most = start;
          for (let t = done; t <= appear; t += 5) most = Math.max(most, distance(t));
          waits++;
          // Left past two radii, it may wander off by as much more and
          // more freely the nearer it was left to four radii.
          const past = Math.max(0, start - 2);
          worst = Math.max(worst, most - start - past / (1 - past / 2));
        }
      }
    }
    expect(waits).toBeGreaterThan(800);
    // The coast after the hit (or a slider's end) and the slow wander only.
    expect(worst).toBeLessThan(0.5);
  });
});

describe("a wait's draws", () => {
  it('never share a random number, however uniform and normal draws mix', () => {
    const used = new Map<number, string>();
    for (const stream of [0, 1, 2]) {
      let calls = 0;
      const r = waitDraws(1, 7, stream, (k) => {
        const by = `stream ${stream} call ${calls}`;
        expect(used.get(k), `number ${k}: ${by}`).toBeUndefined();
        used.set(k, by);
        return ((k * 0.618034) % 1) + 1e-6;
      });
      // A fixed but irregular mix, as a wait's kinds make them.
      for (let j = 0; j < 400; j++, calls++) {
        const pick = (j * 7 + (j >> 3)) % 5;
        if (pick < 2) r.draw();
        else if (pick < 4) r.normal();
        else r.lognormal(1, 0.5);
      }
    }
    expect(used.size).toBeGreaterThan(3 * 400);
  });

  it("come from the wait's own random numbers by default", () => {
    const a = waitDraws(3, 9, 0);
    const b = waitDraws(3, 9, 0);
    const c = waitDraws(3, 10, 0);
    const seq = (r: ReturnType<typeof waitDraws>) => [
      r.draw(),
      r.normal(),
      r.draw(),
      r.lognormal(2, 0.3),
    ];
    const first = seq(a);
    expect(seq(b)).toEqual(first);
    expect(seq(c)).not.toEqual(first);
    for (const v of first) expect(Number.isFinite(v)).toBe(true);
  });
});
