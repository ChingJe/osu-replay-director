/**
 * Auto cursor style `'natural'`: a continuous path modelled on a human
 * player's cursor movement (speed carried through the hits, rounded turns,
 * scattered landing spots, a loose slider follow, and drifting and
 * wandering while waiting).
 *
 * Pure: the objects of one run (consecutive objects the style plays) and the
 * options in, a time-sampled path out. Positions are `[x, y]` pairs.
 *
 * Outline:
 *
 * 1. Aim spots: centre plus a correlated Gaussian offset, small mean shifts,
 *    stacks sweeping slowly, at most 0.8 radii from the centre (the shift
 *    towards the next object and the stack spots are set in step 2).
 * 2. Keypoints (time, position, velocity): hits, dwells before them, the
 *    follow of a lagged and smoothed slider ball, spinner points, and rests:
 *    where the next object is not known yet (it has not appeared plus the
 *    reaction time), the cursor slows down, drifts and wanders until it may
 *    set off.
 * 3. Velocities of the keypoints without one: a flow-scaled Catmull-Rom
 *    tangent (`hitTangent`), without a next object not known yet.
 * 4. Segments between keypoints: quintic Hermite for free moves, cubic while
 *    following, plus a sideways bow and a small wobble; rests follow their
 *    own curve. Steps 3 and 4 run as one pass in order, bounding each free
 *    move, and never change an earlier segment.
 * 5. Samples on a grid, at every keypoint and on each slider's tracking grid.
 *
 * A slider whose path strays more than 1.9 radii from the ball at a tracking
 * check is rebuilt with its lag, window and lean halved, up to 8 passes, the
 * last ones with an exact follow. (Decided on a path that uses only what is
 * known when the slider's head is reached.)
 *
 * No foresight: nothing in the path before an object may be known depends
 * on that object (where it is, or whether it exists); tests check this bit
 * for bit. An object is known from when it starts to fade in plus a
 * reaction time (`NaturalObject.notBefore`).
 *
 * Random numbers are keyed by (seed, the object's index in the whole beatmap,
 * purpose), so a part of a map computed alone matches the whole map.
 */

import type { AutoCursorOptions } from './auto-cursor.ts';

export type Vec = [number, number];

export interface NaturalObject {
  readonly kind: 'circle' | 'slider' | 'spinner';
  /** Index in the whole beatmap: keys the random streams. */
  readonly index: number;
  /** Start and end time. */
  readonly t: number;
  readonly end: number;
  /** Stacked position. */
  readonly x: number;
  readonly y: number;
  /** Stacked end position (sliders; the position otherwise). */
  readonly ex: number;
  readonly ey: number;
  /**
   * Sliders: the last scoring point, the later of the tail judgement and
   * every tick and repeat (a tick of the last span, or the repeat of a very
   * short span, can come after the tail judgement). `end` otherwise.
   */
  readonly last: number;
  /** Times of the slider's scoring points in (t, last]. */
  readonly checks: readonly number[];
  /**
   * The cursor does not set off towards this object before this time, and
   * nothing earlier uses where it is: when it has appeared, plus a reaction
   * time (no foresight). -Infinity when it does not matter.
   */
  readonly notBefore: number;
}

export interface NaturalRun {
  readonly radius: number;
  readonly od: number;
  readonly objects: readonly NaturalObject[];
  /** The slider ball of object `k` (index into `objects`) at `time`, stacked. */
  readonly ballAt: (k: number, time: number) => Vec;
  /**
   * Where and when the cursor was left before the run (by an object the
   * style does not play). Null at the start of the map: the cursor then waits
   * on the first object from a second before it.
   */
  readonly start: { readonly t: number; readonly p: Vec } | null;
  /** Time of the object after the run, if any (a slider before it leaves in time). */
  readonly nextTime: number | null;
  /**
   * Whether the path ends resting a second after the last object. False when something else takes over the cursor
   * after the run: the path then ends where the last object leaves it.
   */
  readonly endHold: boolean;
  /**
   * When the object after the run (played without the style) may be
   * set off towards; the run rests after its last object until then. Null
   * when there is none, or at the end of the map.
   */
  readonly nextKnown: number | null;
  /** Beatmap milliseconds per real millisecond (DT): timings of the rest are in real time. */
  readonly clockRate: number;
  /** Spacing of the sample grid (usually 8 ms). */
  readonly interval: number;
}

export type NaturalOptions = Required<Omit<AutoCursorOptions, 'style'>>;

export interface NaturalPath {
  /** `[time, x, y]`, sorted by time, distinct times. */
  readonly moves: readonly [number, number, number][];
  /** Per object: 1, or less where the follow of a slider was tightened. */
  readonly followScale: readonly number[];
  /** Per object: when the style is done with it (click, leaving a slider, spinner end). */
  readonly leaves: readonly number[];
  /** Where and when the last object leaves the cursor. */
  readonly end: { readonly t: number; readonly p: Vec } | null;
  /** The continuous path. */
  readonly at: (time: number) => Vec;
}

// ------------------------------------------------------------------ helpers
const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const lerp = (a: number, b: number, u: number): number => a + (b - a) * u;
const hyp = (x: number, y: number): number => Math.hypot(x, y);

/** Deterministic random in [0, 1) for (seed, object index, purpose, k). */
export function naturalRandom(seed: number, index: number, purpose: number, k = 0): number {
  let h =
    (Math.imul(seed | 0, 0x9e3779b1) ^
      Math.imul(index + 1, 0x85ebca77) ^
      Math.imul(purpose + 1, 0xc2b2ae3d) ^
      Math.imul(k + 1, 0x27d4eb2f)) |
    0;
  // mulberry32 finaliser, twice
  for (let r = 0; r < 2; r++) {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    h = t ^ (t >>> 14);
  }
  return (h >>> 0) / 4294967296;
}

/** Standard normal pair (Box-Muller). */
function gauss2(seed: number, index: number, purpose: number): Vec {
  const u = Math.max(1e-9, naturalRandom(seed, index, purpose, 0));
  const v = naturalRandom(seed, index, purpose, 1);
  const r = Math.sqrt(-2 * Math.log(u));
  return [r * Math.cos(TAU * v), r * Math.sin(TAU * v)];
}

// Purposes of the random streams.
const P_AIM = 1;
const P_STACK = 2;
const P_BOW = 3;
const P_WOBBLE = 4;
const P_DRIFT = 5;
const P_SPIN = 6;
const P_WANDER = 7;

/**
 * While resting for the next object to appear, the cursor wanders by up to
 * `WANDER_RADII * sqrt(wander)` radii (less where the rest would leave a
 * radius around where it began or the playfield margin): two slow sines per
 * axis, 0.35 to 0.7 real Hz, faded
 * in over `WANDER_RAMP` real ms from the start of the rest (overlapping the
 * slow-down). It does not fade out: the cursor sets off from wherever the
 * rest has it.
 */
const WANDER_RADII = 0.6;
const WANDER_FREQ: readonly [number, number] = [0.35, 0.7];
const WANDER_RAMP = 150;
/** The drift of a rest approaches `4 * drift` px with this time constant (real ms). */
const DRIFT_TAU = 1500;
/** The velocity of a keypoint whose next object is not known yet is set as if the cursor came to rest this long (ms) after it. */
const ABSENT_NEXT = 250;
/** The largest |h10| (and |h11|) of the quintic Hermite basis. */
const HERMITE5_MAX = 0.1975308642;
/** Keys the randomness of a rest at the start of a run, before its first object. */
const REST_KEY_START = -2;
/**
 * Reaction time (real milliseconds) after an object appears before the
 * cursor sets off towards it (no foresight). The
 * caller turns it into beatmap time and gives each object its `notBefore`.
 */
export const NATURAL_REACTION = 120;
/** Shortest and longest time (real ms) to slow down to rest. */
const COAST_MIN = 100;
const COAST_MAX = 250;
/** How far (radii) the cursor may coast while slowing down to rest. */
const COAST_RADII = 0.4;
/** How far (osu! px) a free move may leave the playfield. */
export const PLAYFIELD_MARGIN = 64;
/**
 * A free move stays within this many radii, or this fraction of the
 * distance between its ends (whichever is more), of the straight line.
 */
export const CHORD_RADII = 1;
export const CHORD_FRACTION = 0.25;

/** Human speed carried through a hit, as a fraction of the Catmull-Rom tangent, by time to the neighbours. */
export const TURN_DAMP = 0.7;
export const FLOW_PTS: readonly number[] = [0.7, 0.8, 0.26, 0.32];
export function flowFactor(gap: number): number {
  const pts: [number, number][] = [
    [0, FLOW_PTS[0]!],
    [90, FLOW_PTS[0]!],
    [125, FLOW_PTS[1]!],
    [170, FLOW_PTS[2]!],
    [330, FLOW_PTS[3]!],
  ];
  for (let k = 1; k < pts.length; k++) {
    if (gap <= pts[k]![0]) {
      return lerp(
        pts[k - 1]![1],
        pts[k]![1],
        (gap - pts[k - 1]![0]) / (pts[k]![0] - pts[k - 1]![0]),
      );
    }
  }
  return FLOW_PTS[3]!;
}

/** Same as `spinnerRotationsPerSecond` (rules/spinner.ts), kept here so the style stands alone. */
export function rotationsPerSecond(od: number): number {
  return od > 5 ? 2.5 + ((3.75 - 2.5) * (od - 5)) / 5 : 1.5 + ((2.5 - 1.5) * od) / 5;
}

/** Fastest spinning speed of the style in rad/ms (the game counts up to 0.05). */
export const NATURAL_SPIN_MAX = 0.047;
/** The style's usual spinning speed in rad/ms (380 rpm). */
export const NATURAL_SPIN_SPEED = (2 * Math.PI * 380) / 60000;

/**
 * Base angular speed of the natural spinner (rad/ms): 380 rpm, or faster
 * (up to `NATURAL_SPIN_MAX`) when that might not give the required rotations
 * of a spinner of `duration` ms at `od`, with a 15 % margin after the
 * 120 ms spin-up.
 */
export function naturalSpinSpeed(duration: number, od: number): number {
  let w0 = NATURAL_SPIN_SPEED;
  const need = rotationsPerSecond(od);
  const have = (w0 * 0.9 * (duration - 120)) / TAU / (duration / 1000);
  if (need > 0 && have < need * 1.15) {
    w0 = Math.min(
      NATURAL_SPIN_MAX,
      (need * 1.15 * TAU * duration) / 1000 / (0.9 * Math.max(1, duration - 120)),
    );
  }
  return w0;
}

interface FlowOptions {
  readonly flow: number;
  readonly bow: number;
}

/**
 * Velocity at a keypoint between secants si (from the keypoint before, over hi ms) and so (to the keypoint
 * after, over ho ms). Magnitude: the time-weighted mean secant speed times flowFactor(gap) * 2 * flow.
 * Direction: between the way in and the way out; fast rhythms keep the way in (the turn comes after the
 * hit, a follow-through), slow ones already point the way out (anticipation), as measured on the human.
 * bow < 0.5 shrinks the velocity at sharp turns (less rounding).
 */
export function hitTangent(
  si: Vec,
  so: Vec,
  hi: number,
  ho: number,
  gap: number,
  o: FlowOptions,
  extra = 1,
  gapIn = gap,
  sideHint: Vec | null = null,
): Vec {
  const li = hyp(si[0], si[1]);
  const lo = hyp(so[0], so[1]);
  const speed = (li * ho + lo * hi) / (hi + ho);
  if (speed < 1e-9) return [0, 0];
  const w = gapIn <= 125 ? 0.3 : gapIn >= 200 ? 0.9 : lerp(0.3, 0.9, (gapIn - 125) / 75);
  const ui: Vec = li > 1e-9 ? [si[0] / li, si[1] / li] : [0, 0];
  const uo: Vec = lo > 1e-9 ? [so[0] / lo, so[1] / lo] : [0, 0];
  const wd: Vec = [(1 - w) * ui[0] + w * uo[0], (1 - w) * ui[1] + w * uo[1]];
  const wl = hyp(wd[0], wd[1]);
  // Rounded turn: the bisector (ui + uo) is the direction at the apex of a U.
  let bis: Vec = [ui[0] + uo[0], ui[1] + uo[1]];
  let bl = hyp(bis[0], bis[1]);
  if (bl < 0.05) {
    // an exact reversal: turn to the hinted side (the ball's way, or a random side)
    const hint: Vec = sideHint ?? [-ui[1], ui[0]];
    bis = hint;
    bl = hyp(hint[0], hint[1]) || 1;
  }
  const cos = ui[0] * uo[0] + ui[1] * uo[1];
  const turn = Math.acos(clamp(cos, -1, 1)); // 0..pi
  const k = clamp((turn - Math.PI / 2) / (Math.PI / 3), 0, 1); // 90 deg -> 0, 150 deg and more -> 1
  const ks = k * k * (3 - 2 * k);
  const a1: Vec = wl > 1e-9 ? [wd[0] / wl, wd[1] / wl] : [bis[0] / bl, bis[1] / bl];
  const d: Vec = [lerp(a1[0], bis[0] / bl, ks), lerp(a1[1], bis[1] / bl, ks)];
  const dl = hyp(d[0], d[1]);
  if (dl < 1e-9) return [0, 0];
  let mag = speed * Math.min(1.2, flowFactor(gap) * 2 * o.flow) * extra;
  // Sharp turns are taken slower (a wide loop is not human): damping 0.7 at bow 0.5, none at bow 1.
  if (li > 1e-9 && lo > 1e-9) {
    mag *= lerp(1, (1 + cos) / 2, clamp(TURN_DAMP * 2 * (1 - o.bow), 0, 1));
  }
  return [(d[0] / dl) * mag, (d[1] / dl) * mag];
}

// ------------------------------------------------------------------ main

/** Generates the natural path of one run of objects. */
export function naturalPath(run: NaturalRun, options: NaturalOptions): NaturalPath {
  const o = options;
  const objs = run.objects;
  const seed = Math.max(1, Math.round(o.seed)) | 0;
  // Per-slider follow scale; halved where the first pass strays too far from the ball.
  let followScale = objs.map(() => 1);
  let result: Built;
  // The passes decide the follow of each slider from what is known
  // when its head is reached (a provisional path, without samples); the
  // final path then lets a slider's way out use the next object when it is
  // known by the last follow point (no foresight).
  for (let pass = 0; pass < 8; pass++) {
    result = build(run, o, followScale, seed, false);
    const bad = checkFollow(run, result.at, 1.9);
    if (bad.length === 0) break;
    followScale = followScale.slice();
    for (const i of bad) followScale[i] = pass >= 5 ? 0 : followScale[i]! * 0.5;
  }
  const built = build(run, o, followScale, seed, true);
  return {
    moves: built.moves,
    followScale,
    leaves: built.leaves,
    end: built.end,
    at: built.at,
  };
}

/**
 * Slider indices whose cursor strays more than `limit` radii from the ball at
 * a check (or 8 ms before it).
 */
export function checkFollow(run: NaturalRun, at: (time: number) => Vec, limit: number): number[] {
  const bad: number[] = [];
  const R = run.radius;
  run.objects.forEach((s, i) => {
    if (s.kind !== 'slider') return;
    const times: number[] = [];
    for (let t = s.t + 8; t <= s.last; t += 8) times.push(t);
    for (const t of s.checks) times.push(t);
    for (const t of times) {
      for (const tt of [t, t - 8]) {
        if (tt < s.t) continue;
        const p = at(tt);
        const b = run.ballAt(i, t);
        if (hyp(p[0] - b[0], p[1] - b[1]) > limit * R) {
          bad.push(i);
          return;
        }
      }
    }
  });
  return bad;
}

interface Keypoint {
  t: number;
  p: Vec;
  v: Vec | null;
  /** The slider (its index) or spinner (`'s' + index`) being followed, or null. */
  chain: number | string | null;
  /** Object clicked at this keypoint, or -1. */
  hit: number;
  hold: boolean;
  leave?: boolean;
  side?: Vec;
  /**
   * The cursor sets off here from a rest that began at the keypoint
   * before (`key`: what keys its randomness, the object it rests after). The
   * position and velocity are those of the rest at this time, set once the
   * keypoint before has its velocity (`settleRest`).
   */
  rest?: { key: number; curve?: RestCurve };
  /** A slider's leave: when the keypoint before its head was (what the leave may know). */
  knownBy?: number;
  /**
   * The next object became known only after the move into here began
   * (so the velocity here is that of coming to rest): the move on starts
   * with less of it (`Segment.av`), as far as needed to keep that move
   * within half its bound.
   */
  lateNext?: boolean;
  /**
   * The velocity of a follow or spinning point (not the head or the
   * first spinning point); the segment bound leaves it alone.
   */
  fixedV?: boolean;
}

interface Segment {
  a: Keypoint;
  b: Keypoint;
  free: boolean;
  D: number;
  bow: number;
  wob: number;
  ph: [number, number, number, number];
  /** A rest (from the keypoint it began at to the departure). */
  rest?: RestCurve | undefined;
  /** The velocity it starts with when not `a.v` (see `Keypoint.lateNext`). */
  av?: Vec;
}

/**
 * A rest after keypoint (t0, p0, v0): a quintic slow-down to `s` over
 * `ts` ms (0.4 of the way the velocity would carry: no going back), then a
 * drift towards `s + drift` (time constant `tau`) and the wander.
 */
interface RestCurve {
  t0: number;
  p0: Vec;
  v0: Vec;
  ts: number;
  s: Vec;
  drift: Vec;
  tau: number;
  wander: { amp: number; ramp: number; f: number[]; ph: number[] } | null;
}

/** Position of a rest at `t` (not before its start). */
function restAt(c: RestCurve, t: number): Vec {
  const dt = t - c.t0;
  const vs: Vec = [c.drift[0] / c.tau, c.drift[1] / c.tau];
  if (dt <= c.ts) {
    const u = c.ts > 0 ? clamp(dt / c.ts, 0, 1) : 1;
    const u3 = u * u * u;
    const u4 = u3 * u;
    const u5 = u4 * u;
    const h00 = 1 - 10 * u3 + 15 * u4 - 6 * u5;
    const h10 = u - 6 * u3 + 8 * u4 - 3 * u5;
    const h01 = 10 * u3 - 15 * u4 + 6 * u5;
    const h11 = -4 * u3 + 7 * u4 - 3 * u5;
    return addWander(c, t, [
      h00 * c.p0[0] + h10 * c.ts * c.v0[0] + h01 * c.s[0] + h11 * c.ts * vs[0],
      h00 * c.p0[1] + h10 * c.ts * c.v0[1] + h01 * c.s[1] + h11 * c.ts * vs[1],
    ]);
  }
  const after = dt - c.ts;
  const e = 1 - Math.exp(-after / c.tau);
  return addWander(c, t, [c.s[0] + c.drift[0] * e, c.s[1] + c.drift[1] * e]);
}

/** The wander of a rest added to `p`: faded in from the start of the rest, so it overlaps the slow-down. */
function addWander(c: RestCurve, t: number, p: Vec): Vec {
  let [x, y] = p;
  const w = c.wander;
  if (w && w.amp > 0) {
    const ts = t / 1000;
    const v = clamp((t - c.t0) / w.ramp, 0, 1);
    const k = w.amp * v * v * (3 - 2 * v) * 0.7;
    const wave = (j: number): number => Math.sin(TAU * w.f[j]! * ts + w.ph[j]!);
    const e1 = k * (0.6 * wave(0) + 0.4 * wave(1));
    const e2 = k * (0.6 * wave(2) + 0.4 * wave(3));
    x += e1;
    y += e2;
  }
  return [x, y];
}

interface Built {
  moves: [number, number, number][];
  at: (time: number) => Vec;
  leaves: number[];
  end: { t: number; p: Vec } | null;
}

function build(
  run: NaturalRun,
  o: NaturalOptions,
  followScale: readonly number[],
  seed: number,
  final: boolean,
): Built {
  const R = run.radius;
  const objs = run.objects;
  const ballAt = run.ballAt;
  const n = objs.length;
  const sigma = o.scatter * 0.4 * R;
  const rnd = naturalRandom;
  // Random streams are keyed by the object's index in the whole beatmap, so a part of a map computed alone
  // gives the same randomness as the whole map.
  const gid = (i: number): number => objs[i]!.index;
  const leaves: number[] = objs.map((ob) => ob.t);

  /** Rough spot of an object for its neighbours: its position. */
  const refPoint = (i: number): Vec => [objs[i]!.x, objs[i]!.y];
  const refEnd = (i: number): Vec =>
    objs[i]!.kind === 'slider' ? [objs[i]!.ex, objs[i]!.ey] : [objs[i]!.x, objs[i]!.y];

  // ---- 1. aim spots (circles and slider heads)
  const aims: (Vec | null)[] = new Array<Vec | null>(n).fill(null);
  let prevNoise: Vec = [0, 0];
  let prevT = -1e9;
  for (let i = 0; i < n; i++) {
    const ob = objs[i]!;
    if (ob.kind === 'spinner') {
      prevT = -1e9;
      continue;
    }
    const gap = ob.t - prevT;
    const rho = Math.exp(-gap / 200);
    const g = gauss2(seed, gid(i), P_AIM);
    const k = Math.sqrt(1 - rho * rho);
    const noise: Vec = [rho * prevNoise[0] + k * g[0], rho * prevNoise[1] + k * g[1]];
    prevNoise = noise;
    prevT = ob.t;
    const prev = objs[i - 1] && objs[i - 1]!.kind !== 'spinner' ? i - 1 : -1;
    let ax = ob.x + noise[0] * sigma;
    let ay = ob.y + noise[1] * sigma;
    // Small mean shifts seen in the human data: a little short along the way in, a little towards the next object.
    const shift = o.scatter * 2 * R;
    if (prev >= 0) {
      const [px, py] = refEnd(prev);
      const d = hyp(ob.x - px, ob.y - py);
      if (d > 1) {
        ax -= ((ob.x - px) / d) * 0.03 * shift;
        ay -= ((ob.y - py) / d) * 0.03 * shift;
      }
    }
    // The shift towards the next object is added in step 2, once it
    // is known when this spot is first used (no foresight).
    aims[i] = [ax, ay];
  }
  // Stacks: notes on (almost) the same spot share one slowly sweeping offset
  // (the spots themselves are set in step 2, see `aimOf`).
  const sweep = 0.04 * o.drift; // px/ms
  /** For a note of a stack after its first: the first note and the sweep's direction. */
  const stackOf: ({ first: number; angle: number } | null)[] = new Array(n).fill(null);
  /** For the first note of a stack: its offset from its centre, once its spot is set. */
  const stackBase: (Vec | null)[] = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    if (objs[i]!.kind !== 'circle') continue;
    let j = i;
    while (
      j + 1 < n &&
      objs[j + 1]!.kind === 'circle' &&
      hyp(objs[j + 1]!.x - objs[j]!.x, objs[j + 1]!.y - objs[j]!.y) < 0.3 * R &&
      objs[j + 1]!.t - objs[j]!.t <= 300
    ) {
      j++;
    }
    if (j === i) continue;
    const angle = rnd(seed, gid(i), P_STACK) * TAU;
    for (let k = i + 1; k <= j; k++) stackOf[k] = { first: i, angle };
    i = j;
  }

  // ---- 2. keypoints: {t, p, v (explicit or null), chain, hit (object index or -1), hold}
  const K: Keypoint[] = [];
  const push = (kp: Keypoint): void => {
    const last = K[K.length - 1];
    if (last && kp.t <= last.t + 0.5) {
      // Within half a millisecond: a hit or a follow point takes the place of
      // the keypoint before, but never of a hit (the head of a slider shorter
      // than that keeps its click, its leave is dropped).
      if ((kp.hit >= 0 || kp.chain !== null) && !(last.hit >= 0 && kp.hit < 0))
        K[K.length - 1] = kp;
      return;
    }
    K.push(kp);
  };
  const tight = o.follow;
  const lagBase = lerp(24, 0, tight); // ms behind the ball
  const winBase = lerp(240, 0, tight); // moving-average window (cuts corners and repeats)
  const tauBase = lerp(120, 10, tight); // how slowly the head offset decays (capped by the slider's length)
  const driftSpeed = 0.046 * o.drift; // px/ms while holding still
  const driftCap = 4 * o.drift; // px

  /** A drift velocity for a dwell of `dur` ms before object `i`. */
  const driftVelocity = (i: number, dur: number): Vec => {
    const a = rnd(seed, gid(i), P_DRIFT) * TAU;
    const sp = dur > 0 ? Math.min(driftSpeed, driftCap / dur) : 0;
    return [Math.cos(a) * sp, Math.sin(a) * sp];
  };

  const rate = run.clockRate > 0 ? run.clockRate : 1;
  /**
   * After the keypoint just pushed (at `tA`), rest until `tDepart` (no
   * foresight): the departure keypoint takes the
   * rest's position and velocity at that time. `key` keys the randomness:
   * the object the cursor rests after, so that the rest does not depend on
   * what comes next.
   */
  const restUntil = (key: number, tA: number, tDepart: number): void => {
    if (!(tDepart > tA + 0.5)) return;
    push({
      t: tDepart,
      p: K[K.length - 1]!.p,
      v: null,
      chain: null,
      hit: -1,
      hold: false,
      rest: { key },
    });
  };
  const holdBetween = (i: number, tA: number, pA: Vec, tB: number, pB: Vec): void => {
    // Hold keypoints in long gaps: leave a little after the previous hit, arrive a little before the next,
    // or (arrival > 0) arrive early and wait.
    const g = tB - tA;
    if (g <= 170) return;
    const D = hyp(pB[0] - pA[0], pB[1] - pA[1]);
    const dep = clamp((g - 250) * 0.1, 0, 30);
    let dwell = clamp((g - 400) * 0.02, 0, 10);
    let move = g - dep - dwell;
    const need = clamp(70 + 0.6 * D, 60, 320);
    if (o.arrival > 0 && need < move) {
      const m2 = lerp(move, need, o.arrival);
      dwell += move - m2;
      move = m2;
    }
    const dv = driftVelocity(i, dwell);
    if (dwell >= 15) {
      push({
        t: tB - dwell,
        p: [pB[0] - dv[0] * dwell, pB[1] - dv[1] * dwell],
        v: dv,
        chain: null,
        hit: -1,
        hold: true,
      });
    }
  };

  /** Where the previous object left the cursor. */
  let cur: { t: number; p: Vec } | null = null;
  if (run.start) {
    // The cursor comes from an object the style does not play.
    cur = { t: run.start.t, p: run.start.p };
    push({ t: cur.t, p: cur.p, v: [0, 0], chain: null, hit: -1, hold: true });
  }
  /**
   * The cursor slows down to rest where it is until it may set off
   * towards object `i` (`notBefore`: it has appeared, plus a reaction time).
   */
  const waitFor = (i: number): void => {
    const ob = objs[i]!;
    if (!cur) return;
    const t = Math.min(ob.notBefore, ob.t);
    if (!(t > cur.t + 0.5)) {
      // Known only after the move into the keypoint before began: that
      // keypoint's velocity was set for coming to rest (`velocityAt`); the
      // move on starts slower (`lateNext`). (As the final path decides it:
      // the provisional passes of a slider's follow see the same.)
      const last = K[K.length - 1];
      const knownBy = K[K.length - 2]?.t ?? Number.NEGATIVE_INFINITY;
      if (last && last.t === cur.t && last.v === null && ob.notBefore > knownBy)
        last.lateNext = true;
      return;
    }
    // Departing at once when the object becomes known right after: the rest
    // has barely begun, so the path does not change abruptly with the time.
    restUntil(i > 0 ? gid(i - 1) : REST_KEY_START, cur.t, t);
    cur = { t, p: cur.p };
  };

  function target(i: number, ob: NaturalObject, t: number, L: number, W: number): Vec {
    // Mean of the ball over [t-L-W/2, t-L+W/2], clamped to the slider's time.
    if (W < 1) return ballAt(i, clamp(t - L, ob.t, ob.end));
    let x = 0;
    let y = 0;
    const m = 6;
    for (let j = 0; j <= m; j++) {
      const tt = clamp(t - L + W * (j / m - 0.5), ob.t, ob.end);
      const b = ballAt(i, tt);
      x += b[0];
      y += b[1];
    }
    return [x / (m + 1), y / (m + 1)];
  }

  function addSpinner(i: number, ob: NaturalObject): void {
    // Human-like spinning: counter-clockwise on screen, varying radius, ~380 rpm, wandering centre.
    const dur = ob.end - ob.t;
    const r0 = rnd(seed, gid(i), P_SPIN, 0);
    // Faster when 380 rpm might not give the required rotations (core/src/rules/spinner.ts).
    const w0 = naturalSpinSpeed(dur, run.od);
    const ph = [0, 1, 2, 3, 4].map((k) => rnd(seed, gid(i), P_SPIN, k + 1) * TAU) as [
      number,
      number,
      number,
      number,
      number,
    ];
    const radius = (t: number): number =>
      42 * (1 + 0.2 * Math.sin((TAU * t) / 650 + ph[0]) + 0.08 * Math.sin((TAU * t) / 230 + ph[1]));
    const cx = (t: number): number => ob.x + 5 * Math.sin((TAU * t) / 900 + ph[2]);
    const cy = (t: number): number => ob.y + 5 * Math.cos((TAU * t) / 1100 + ph[3]);
    // angle: starts where the cursor comes from, decreasing (counter-clockwise on screen, y down)
    const a0 = cur ? Math.atan2(cur.p[1] - ob.y, cur.p[0] - ob.x) : r0 * TAU;
    const omega = (t: number): number =>
      w0 * (t < 120 ? 0.35 + 0.65 * (t / 120) : 1) * (1 + 0.06 * Math.sin((TAU * t) / 800 + ph[4]));
    // integrate angle on a 4 ms grid
    const angles = [a0];
    for (let t = 4; t <= dur + 4; t += 4)
      angles.push(angles[angles.length - 1]! - omega(t - 2) * 4);
    const pos = (t: number): Vec => {
      const k = clamp(t / 4, 0, angles.length - 1);
      const j = Math.floor(k);
      const a = lerp(angles[j]!, angles[Math.min(j + 1, angles.length - 1)]!, k - j);
      const r = radius(t);
      return [cx(t) + r * Math.cos(a), cy(t) + r * Math.sin(a)];
    };
    const start = pos(0);
    if (cur) holdBetween(i, cur.t, cur.p, ob.t, start);
    else push({ t: ob.t - 1000, p: start, v: [0, 0], chain: null, hit: -1, hold: true });
    for (let t = 0; t <= dur; t += 8) {
      const p = pos(t);
      const p1 = pos(Math.max(0, t - 2));
      const p2 = pos(t + 2);
      const dt = t === 0 ? 2 : 4;
      push({
        t: ob.t + t,
        p,
        v: [(p2[0] - p1[0]) / dt, (p2[1] - p1[1]) / dt],
        chain: 's' + i,
        hit: t === 0 ? i : -1,
        hold: false,
        fixedV: t > 0 && t + 8 <= dur,
      });
    }
    const pe = pos(dur);
    if (ob.end > K[K.length - 1]!.t) {
      push({ t: ob.end, p: pe, v: null, chain: 's' + i, hit: -1, hold: false });
    }
    cur = { t: ob.end, p: pe };
    leaves[i] = ob.end;
  }

  /**
   * How the object before uses the next one: until when the way out of
   * it may use the next object (`exit`), and for a slider the time its
   * follow was decided with (`head`).
   */
  let previous: { exit: number; head: number | null } | null = null;
  /**
   * Object `i`'s spot with the small shift towards the object after it
   * (no foresight): only when that object is known by the time this spot
   * is first used: the start of the move into it (`leftAt`), or earlier when
   * the way out of the object before already heads here.
   */
  const aimOf = (i: number, leftAt: number): Vec => {
    const ob = objs[i]!;
    const next = objs[i + 1];
    const clampTo = (off: Vec, radius: number): Vec => {
      const l = hyp(off[0], off[1]);
      return l > radius ? [(off[0] * radius) / l, (off[1] * radius) / l] : off;
    };
    let usedFrom = leftAt;
    if (previous && ob.notBefore <= previous.exit) usedFrom = Math.min(usedFrom, previous.exit);
    if (previous && previous.head !== null && ob.notBefore <= previous.head) {
      usedFrom = Math.min(usedFrom, previous.head);
    }
    const known = next !== undefined && next.notBefore <= usedFrom;
    const stack = stackOf[i];
    let off: Vec;
    if (stack) {
      // A later note of a stack: the first note's offset, swept along.
      const base = stackBase[stack.first]!;
      const dt = ob.t - objs[stack.first]!.t;
      off = clampTo(
        [
          base[0] + Math.cos(stack.angle) * sweep * dt,
          base[1] + Math.sin(stack.angle) * sweep * dt,
        ],
        0.6 * R,
      );
    } else {
      let [ax, ay] = aims[i]!;
      if (known && next.kind !== 'spinner') {
        const [qx, qy] = refPoint(i + 1);
        const d = hyp(qx - ob.x, qy - ob.y);
        const shift = o.scatter * 2 * R;
        if (d > 1) {
          ax += ((qx - ob.x) / d) * 0.05 * shift;
          ay += ((qy - ob.y) / d) * 0.05 * shift;
        }
      }
      off = [ax - ob.x, ay - ob.y];
      // The first note of a stack: kept within 0.6 radii like the others
      // when the next note is known by then.
      if (stackOf[i + 1]?.first === i) {
        stackBase[i] = off;
        if (known) off = clampTo(off, 0.6 * R);
      }
    }
    off = clampTo(off, 0.8 * R);
    return [ob.x + off[0], ob.y + off[1]];
  };

  for (let i = 0; i < n; i++) {
    const ob = objs[i]!;
    const leftAt = cur ? cur.t : Number.NEGATIVE_INFINITY;
    waitFor(i);
    if (ob.kind === 'spinner') {
      addSpinner(i, ob);
      previous = { exit: K[K.length - 2]?.t ?? Number.NEGATIVE_INFINITY, head: null };
      continue;
    }
    const aim = aimOf(i, leftAt);
    if (!cur) push({ t: ob.t - 1000, p: aim, v: [0, 0], chain: null, hit: -1, hold: true });
    else holdBetween(i, cur.t, cur.p, ob.t, aim);
    push({
      t: ob.t,
      p: aim,
      v: null,
      chain: ob.kind === 'slider' ? i : null,
      hit: i,
      hold: false,
    });
    if (ob.kind === 'circle') {
      cur = { t: ob.t, p: aim };
      leaves[i] = ob.t;
      previous = { exit: K[K.length - 2]?.t ?? Number.NEGATIVE_INFINITY, head: null };
      continue;
    }
    // Slider: follow a lagged, smoothed ball; leave after the last scoring point.
    const sc = followScale[i]!;
    const nextT = i + 1 < n ? objs[i + 1]!.t : run.nextTime;
    let leave = tight <= 0.5 ? ob.last : lerp(ob.last, ob.end, (tight - 0.5) * 2);
    if (nextT !== null && nextT < leave + 8) leave = Math.max(ob.t, Math.min(leave, nextT - 8));
    // Never before the last scoring point (still before the next click).
    if (leave < ob.last)
      leave = nextT !== null ? Math.min(ob.last, Math.max(ob.t, nextT - 1)) : ob.last;
    const L = lagBase * sc;
    const W = winBase * sc;
    const tau = Math.max(1, Math.min(tauBase, 0.4 * (leave - ob.t)) * sc);
    const b0 = target(i, ob, ob.t, L, W);
    const off0: Vec = [aim[0] - b0[0], aim[1] - b0[1]];
    // Keep the incoming motion at the head and blend into the follow (critically damped).
    const headKp = K[K.length - 1]!;
    const before = K[K.length - 2];
    // What the slider may know about the object after it: whatever is
    // known when the move into its head began (the self-check makes the whole
    // follow depend on the lean and the way out).
    const knownBy = before ? before.t : Number.NEGATIVE_INFINITY;
    let vin: Vec = [0, 0];
    if (before && headKp.t > before.t) {
      const h = headKp.t - before.t;
      const c = Math.min(1.2, flowFactor(h) * 2 * o.flow) * sc;
      vin = [((aim[0] - before.p[0]) / h) * c, ((aim[1] - before.p[1]) / h) * c];
    }
    const tb0 = target(i, ob, ob.t, L, W);
    const tb1 = target(i, ob, ob.t + 4, L, W);
    const keep = 0.5; // how much of the incoming velocity carries into the follow
    const dv0: Vec = [
      keep * vin[0] - (tb1[0] - tb0[0]) / 4 + off0[0] / tau,
      keep * vin[1] - (tb1[1] - tb0[1]) / 4 + off0[1] / tau,
    ];
    // Anticipation: in the last part of the follow, lean towards the next object.
    const nx = objs[i + 1];
    const nAim: Vec | null = nx ? (aims[i + 1] ?? [nx.x, nx.y]) : null;
    const bl = target(i, ob, leave, L, W);
    let ant: Vec = [0, 0];
    const Ta = Math.min(60, leave - ob.t);
    if (nAim && Ta > 0 && nx!.notBefore <= knownBy) {
      const dx = nAim[0] - bl[0];
      const dy = nAim[1] - bl[1];
      const l = hyp(dx, dy);
      const A = Math.min(0.5 * l, 0.9 * R) * Math.max(0, 1 - tight) * 2 * sc;
      if (l > 1) ant = [(dx / l) * A, (dy / l) * A];
    }
    const fpos = (t: number): Vec => {
      const b = target(i, ob, t, L, W);
      const dt = t - ob.t;
      const e = Math.exp(-dt / tau);
      const u = Ta > 0 ? clamp((t - (leave - Ta)) / Ta, 0, 1) : 0;
      const sm = u * u * (3 - 2 * u);
      return [
        b[0] + (off0[0] + dv0[0] * dt) * e + ant[0] * sm,
        b[1] + (off0[1] + dv0[1] * dt) * e + ant[1] * sm,
      ];
    };
    const short = leave - ob.t < 70 && sc === 1;
    {
      const b1 = ballAt(i, Math.min(ob.end, ob.t + 20));
      const dx = b1[0] - ob.x;
      const dy = b1[1] - ob.y;
      const l = hyp(dx, dy);
      if (l > 0.5) headKp.side = [dx / l, dy / l];
    }
    // A kick slider is part of the flow: no follow points, the head keeps its flow tangent (set later).
    if (!short) {
      const p1 = fpos(ob.t);
      const p2 = fpos(ob.t + 2);
      headKp.v = [(p2[0] - p1[0]) / 2, (p2[1] - p1[1]) / 2];
    }
    const step = sc === 0 ? 8 : 16;
    for (let t = ob.t + step; !short && t < leave - 4; t += step) {
      const p = fpos(t);
      const p1 = fpos(t - 2);
      const p2 = fpos(t + 2);
      push({
        t,
        p,
        v: [(p2[0] - p1[0]) / 4, (p2[1] - p1[1]) / 4],
        chain: i,
        hit: -1,
        hold: false,
        fixedV: true,
      });
    }
    const pl = fpos(leave);
    push({
      t: leave,
      p: pl,
      v: null,
      chain: i,
      hit: -1,
      hold: false,
      leave: true,
      ...(final ? {} : { knownBy }),
    });
    cur = { t: leave, p: pl };
    leaves[i] = leave;
    previous = {
      exit: final ? (K[K.length - 2]?.t ?? Number.NEGATIVE_INFINITY) : knownBy,
      head: knownBy,
    };
  }
  // Before an object the style does not play, rest until it may be set off towards.
  if (cur && !run.endHold && run.nextKnown !== null && run.nextKnown > cur.t + 0.5) {
    restUntil(n > 0 ? gid(n - 1) : REST_KEY_START, cur.t, run.nextKnown);
    cur = { t: run.nextKnown, p: cur.p };
  }
  const endKp = K[K.length - 1];
  // At the end of the map: rest for a second (as before any object that
  // has not appeared yet, so the last objects do not know they are last).
  if (cur && run.endHold) restUntil(n > 0 ? gid(n - 1) : REST_KEY_START, cur.t, cur.t + 1000);

  // ---- 3. tangents for keypoints without explicit velocity: flow-scaled non-uniform Catmull-Rom
  /**
   * The rest that keypoint `k` departs from, which began at keypoint
   * `k - 1`: slow down from its velocity over 100 to 250 real ms, coasting at
   * most half a radius (step 3 caps that velocity), then drift and wander.
   * The keypoint takes the rest's position and velocity.
   */
  const settleRest = (k: number): void => {
    const kp = K[k]!;
    const prev = K[k - 1]!;
    const v = prev.v ?? [0, 0];
    const speed = hyp(v[0], v[1]);
    const reach = COAST_RADII * R;
    // The velocity was capped (step 3) so that this coast stays within reach;
    // it is not changed here: the segment into the rest already uses it.
    const ts =
      speed > 1e-9
        ? clamp(reach / (0.4 * speed), COAST_MIN * rate, COAST_MAX * rate)
        : COAST_MIN * rate;
    const v0 = v;
    const sp: Vec = [prev.p[0] + 0.4 * ts * v0[0], prev.p[1] + 0.4 * ts * v0[1]];
    const key = kp.rest!.key;
    const da = rnd(seed, key, P_DRIFT, 2) * TAU;
    const drift: Vec = [Math.cos(da) * driftCap, Math.sin(da) * driftCap];
    let wander: RestCurve['wander'] = null;
    if (o.wander > 0) {
      // Within a radius of where the rest began (so within the chord bound
      // whatever comes next) and within the playfield margin.
      const room = Math.min(
        R - hyp(sp[0] - prev.p[0], sp[1] - prev.p[1]) - driftCap - 1,
        PLAYFIELD_MARGIN - 1 - driftCap + Math.min(sp[0], 512 - sp[0], sp[1], 384 - sp[1]),
      );
      const [f0, f1] = WANDER_FREQ;
      wander = {
        amp: Math.max(0, Math.min(WANDER_RADII * R * Math.sqrt(o.wander), room)),
        ramp: WANDER_RAMP * rate,
        f: [0, 1, 2, 3].map((j) => lerp(f0, f1, rnd(seed, key, P_WANDER, j)) / rate),
        ph: [0, 1, 2, 3].map((j) => rnd(seed, key, P_WANDER, j + 4) * TAU),
      };
    }
    const curve: RestCurve = {
      t0: prev.t,
      p0: prev.p,
      v0,
      ts,
      s: sp,
      drift,
      tau: DRIFT_TAU * rate,
      wander,
    };
    kp.rest!.curve = curve;
    kp.p = restAt(curve, kp.t);
    const p1 = restAt(curve, Math.max(prev.t, kp.t - 0.5));
    const p2 = restAt(curve, kp.t + 0.5);
    const h = kp.t + 0.5 - Math.max(prev.t, kp.t - 0.5);
    kp.v = [(p2[0] - p1[0]) / h, (p2[1] - p1[1]) / h];
    kp.fixedV = true;
  };

  /** The object a keypoint belongs to, or -1. */
  const ownerOf = (kp: Keypoint): number => {
    if (kp.hit >= 0) return kp.hit;
    if (typeof kp.chain === 'number') return kp.chain;
    if (typeof kp.chain === 'string') return Number(kp.chain.slice(1));
    return -1;
  };
  /** The flow-scaled tangent of keypoint `k` between neighbours `a` (at index `ka`) and `b`. */
  const tangentAt = (k: number, kp: Keypoint, a: Keypoint, b: Keypoint, ka: number): Vec => {
    const hi = kp.t - a.t;
    const ho = b.t - kp.t;
    const si: Vec = [(kp.p[0] - a.p[0]) / hi, (kp.p[1] - a.p[1]) / hi];
    const so: Vec = [(b.p[0] - kp.p[0]) / ho, (b.p[1] - kp.p[1]) / ho];
    // the gap that sets how much speed is carried: time to the free (non-follow) neighbours
    let g = Number.POSITIVE_INFINITY;
    if (!(a.chain !== null && a.chain === kp.chain)) g = Math.min(g, hi);
    if (!(b.chain !== null && b.chain === kp.chain)) g = Math.min(g, ho);
    if (!Number.isFinite(g)) g = Math.min(hi, ho);
    let v = hitTangent(
      si,
      so,
      hi,
      ho,
      g,
      o,
      kp.leave ? 1.3 : 1,
      kp.leave ? 185 : a.chain !== null && a.chain === kp.chain ? g : hi,
      kp.side ?? null,
    );
    // Arriving out of a dwell: almost at rest.
    const prevKp = K[k - 1];
    if (prevKp && prevKp.hold && ka !== k - 1) {
      const h = kp.t - prevKp.t;
      // At most 0.02 px/ms and 4 px of extra travel over the dwell: a fixed
      // 0.02 px/ms would carry the cursor up to 20 px off the note over a
      // long wait (arrival > 0).
      const lim =
        (0.3 * hyp(kp.p[0] - prevKp.p[0], kp.p[1] - prevKp.p[1])) / h + Math.min(0.02, 4 / h);
      const l = hyp(v[0], v[1]);
      if (l > lim) v = [(v[0] * lim) / l, (v[1] * lim) / l];
    }
    if (typeof kp.chain === 'number' && kp.hit >= 0 && followScale[kp.chain]! < 1) {
      v = [v[0] * followScale[kp.chain]!, v[1] * followScale[kp.chain]!];
    }
    return v;
  };
  /** Step 3 for keypoint `k`: its velocity (unless given), capped for the move out of it. */
  const velocityAt = (k: number): void => {
    const kp = K[k]!;
    if (kp.fixedV) return;
    // Neighbours for the direction and speed: skip the hold points of long gaps (they only shape the dwell).
    let ka = k - 1;
    let kb = k + 1;
    while (K[ka] && K[ka]!.hold && K[ka - 1]) ka--;
    while (K[kb] && K[kb]!.hold && K[kb + 1]) kb++;
    const a = K[ka];
    let b = K[kb];
    // A next object not known yet when the move
    // into this keypoint began (for a slider's leave: when its head was
    // reached) is not used: as if the cursor came to rest after it.
    const knownBy = kp.knownBy ?? K[k - 1]?.t ?? Number.NEGATIVE_INFINITY;
    const nextObject = b ? ownerOf(b) : -1;
    const absent =
      !b ||
      K[k + 1]?.rest !== undefined ||
      (nextObject >= 0 && nextObject !== ownerOf(kp) && objs[nextObject]!.notBefore > knownBy);
    if (!kp.v) {
      if (!a || (!b && kp.hit < 0 && !kp.leave && typeof kp.chain !== 'string')) {
        kp.v = [0, 0];
        return;
      }
      if (absent)
        b = { t: kp.t + ABSENT_NEXT, p: kp.p, v: null, chain: null, hit: -1, hold: false };
      kp.v = tangentAt(k, kp, a, b!, ka);
    }
    // Keep what this velocity adds to the free move out of here within
    // half the bound of that move (the other half is for the far end and the
    // bow, see `bound`). Decided with what is known when the move into here
    // began: where the move goes when known, else as for a rest.
    // (The same whether a rest follows or not: that depends on the next
    // object, which may not be known yet.)
    const out = K[k + 1];
    if (out && !(out.chain !== null && out.chain === kp.chain)) {
      const speed = hyp(kp.v[0], kp.v[1]);
      let cap: number;
      if (absent || !b || out.rest) {
        cap = (COAST_RADII * R) / (0.4 * COAST_MIN * rate);
      } else {
        const chord = hyp(b.p[0] - kp.p[0], b.p[1] - kp.p[1]);
        const allowed = Math.max(CHORD_RADII * R, CHORD_FRACTION * chord);
        cap = (0.5 * allowed) / ((out.t - kp.t) * HERMITE5_MAX);
      }
      if (speed > cap) kp.v = [(kp.v[0] * cap) / speed, (kp.v[1] * cap) / speed];
    }
  };
  // ---- 4. per-segment bow and wobble
  const segs: Segment[] = [];
  /** Index of the first hit keypoint after each keypoint (instead of a slice and find per segment). */
  const nextHit = new Array<number>(K.length + 1).fill(-1);
  for (let k = K.length - 1; k >= 0; k--) nextHit[k] = K[k]!.hit >= 0 ? k : nextHit[k + 1]!;
  /** Step 4 for the segment from keypoint `k` to the next: its bow and wobble. */
  const makeSegment = (k: number): Segment => {
    const a = K[k]!;
    const b = K[k + 1]!;
    const free = !(a.chain !== null && a.chain === b.chain) && !b.rest;
    const D = hyp(b.p[0] - a.p[0], b.p[1] - a.p[1]);
    const id = b.hit >= 0 ? gid(b.hit) : 1000000 + Math.round(b.t);
    let bow = 0;
    if (free && D > 0.5 * R && o.bow > 0.5) {
      // sign: mostly the side away from the object after (rounding into it)
      const nk = k + 2 < K.length ? nextHit[k + 2]! : -1;
      // Only an object that is known by then.
      const nx = nk >= 0 && objs[K[nk]!.hit]!.notBefore <= a.t ? K[nk]! : null;
      let side = rnd(seed, id, P_BOW, 0) < 0.5 ? 1 : -1;
      if (nx) {
        const cr = (b.p[0] - a.p[0]) * (nx.p[1] - b.p[1]) - (b.p[1] - a.p[1]) * (nx.p[0] - b.p[0]);
        if (Math.abs(cr) > 1e-6 && rnd(seed, id, P_BOW, 1) < 0.7) side = -Math.sign(cr);
      }
      bow = side * Math.max(0, o.bow - 0.5) * 2 * 0.08 * (0.5 + rnd(seed, id, P_BOW, 2));
    }
    const dur = b.t - a.t;
    const wob = free && dur > 120 ? o.drift * 1.6 : 0; // px, wobble amplitude in slow segments
    return {
      rest: b.rest?.curve,
      a,
      b,
      free,
      D,
      bow,
      wob,
      ph: [
        rnd(seed, id, P_WOBBLE, 0) * TAU,
        rnd(seed, id, P_WOBBLE, 1) * TAU,
        3 + 4 * rnd(seed, id, P_WOBBLE, 2),
        5 + 4 * rnd(seed, id, P_WOBBLE, 3),
      ],
    };
  };

  const evalSeg = (s: Segment, t: number): Vec => {
    if (s.rest) return restAt(s.rest, clamp(t, s.a.t, s.b.t));
    const { a, b } = s;
    const av = s.av ?? a.v!;
    const bv = b.v!;
    const h = b.t - a.t;
    const u = clamp((t - a.t) / h, 0, 1);
    const u2 = u * u;
    const u3 = u2 * u;
    let h00: number;
    let h10: number;
    let h01: number;
    let h11: number;
    if (s.free) {
      // Quintic Hermite with zero acceleration at both ends: a more peaked speed profile between hits.
      const u4 = u3 * u;
      const u5 = u4 * u;
      h00 = 1 - 10 * u3 + 15 * u4 - 6 * u5;
      h10 = u - 6 * u3 + 8 * u4 - 3 * u5;
      h01 = 10 * u3 - 15 * u4 + 6 * u5;
      h11 = -4 * u3 + 7 * u4 - 3 * u5;
    } else {
      h00 = 2 * u3 - 3 * u2 + 1;
      h10 = u3 - 2 * u2 + u;
      h01 = -2 * u3 + 3 * u2;
      h11 = u3 - u2;
    }
    let x = h00 * a.p[0] + h10 * h * av[0] + h01 * b.p[0] + h11 * h * bv[0];
    let y = h00 * a.p[1] + h10 * h * av[1] + h01 * b.p[1] + h11 * h * bv[1];
    const env = 16 * u2 * (1 - u) * (1 - u); // zero value and slope at both ends
    if (s.bow !== 0) {
      const dx = (b.p[0] - a.p[0]) / s.D;
      const dy = (b.p[1] - a.p[1]) / s.D;
      x += -dy * s.bow * s.D * env;
      y += dx * s.bow * s.D * env;
    }
    if (s.wob > 0) {
      const ts = t / 1000;
      x +=
        s.wob *
        env *
        0.5 *
        (Math.sin(TAU * s.ph[2] * ts + s.ph[0]) +
          0.5 * Math.sin(TAU * s.ph[3] * 1.7 * ts + s.ph[1]));
      y +=
        s.wob *
        env *
        0.5 *
        (Math.cos(TAU * s.ph[3] * ts + s.ph[1]) +
          0.5 * Math.cos(TAU * s.ph[2] * 1.3 * ts + s.ph[0]));
    }
    return [x, y];
  };
  // Bound every free segment. The endpoint velocities are multiplied by the
  // segment's duration, which with a fast exit (from a slider or a spinner)
  // could carry the cursor far off and back. The velocity
  // at the start of a move is capped when it is computed (step 3, with what
  // is known by then); here the velocity at the far end (unless it is that of
  // a follow, a spinner or a rest) and the bow are reduced until the segment
  // stays within max(CHORD_RADII radii, CHORD_FRACTION of its length) of its
  // chord and within PLAYFIELD_MARGIN of the playfield. The chord of a
  // segment is that of the move it is part of: from the keypoint the cursor
  // left (a click, the end of a follow, spinning or a rest) to the one it
  // goes to, across the dwell points. Rests are bounded by construction
  // (within a radius of where they began). Nothing here reaches back into an
  // earlier segment (no foresight).
  const anchor = (kp: Keypoint): boolean => !kp.hold && !kp.rest;
  const chordFrom: Vec[] = [];
  const chordTo: Vec[] = [];
  {
    let last: Vec = K.length ? K[0]!.p : [0, 0];
    for (let k = 0; k < K.length; k++) {
      if (anchor(K[k]!)) last = K[k]!.p;
      chordFrom.push(last);
    }
    let next: Vec = K.length ? K[K.length - 1]!.p : [0, 0];
    for (let k = K.length - 1; k >= 0; k--) {
      if (anchor(K[k]!)) next = K[k]!.p;
      chordTo[k] = next;
    }
  }
  const excursion = (s: Segment, k: number): { off: number; out: number; length: number } => {
    const from = chordFrom[k]!;
    const to = chordTo[k + 1]!;
    const ax = from[0];
    const ay = from[1];
    const dx = to[0] - ax;
    const dy = to[1] - ay;
    const l2 = dx * dx + dy * dy;
    let off = 0;
    let out = 0;
    const steps = 32;
    for (let j = 0; j <= steps; j++) {
      const t = s.a.t + ((s.b.t - s.a.t) * j) / steps;
      const [x, y] = evalSeg(s, t);
      const u = l2 > 0 ? clamp(((x - ax) * dx + (y - ay) * dy) / l2, 0, 1) : 0;
      off = Math.max(off, hyp(x - ax - u * dx, y - ay - u * dy));
      out = Math.max(out, -x, x - 512, -y, y - 384);
    }
    return { off, out, length: Math.sqrt(l2) };
  };
  const bound = (s: Segment, k: number): void => {
    for (let iter = 0; iter < 60; iter++) {
      const { off, out, length } = excursion(s, k);
      const allowed = Math.max(CHORD_RADII * R, CHORD_FRACTION * length) - 0.5;
      if (off <= allowed && out <= PLAYFIELD_MARGIN - 0.5) break;
      let any = false;
      const b = s.b;
      if (!b.fixedV && b.v && (b.v[0] !== 0 || b.v[1] !== 0)) {
        b.v = iter >= 50 ? [0, 0] : [b.v[0] * 0.8, b.v[1] * 0.8];
        any = true;
      }
      if (s.bow !== 0) {
        s.bow = iter >= 50 ? 0 : s.bow * 0.8;
        any = true;
      }
      if (!any) break;
    }
  };
  // Steps 3 and 4 in one pass, in order: a keypoint's velocity, then the
  // segment into it, bounded by changing only that velocity (which the next
  // segment then starts with); a rest is settled from the velocity it
  // begins with once that is final. Nothing reaches back into an earlier
  // segment, so nothing earlier depends on later objects (no foresight).
  for (let k = 0; k < K.length; k++) {
    if (K[k]!.rest) settleRest(k);
    else velocityAt(k);
    if (k >= 1) {
      const segment = makeSegment(k - 1);
      const a = segment.a;
      if (a.lateNext && segment.free && !segment.rest && a.v) {
        const from = chordFrom[k - 1]!;
        const to = chordTo[k]!;
        const allowed = Math.max(
          CHORD_RADII * R,
          CHORD_FRACTION * hyp(to[0] - from[0], to[1] - from[1]),
        );
        const speed = hyp(a.v[0], a.v[1]);
        const cap = (0.5 * allowed) / ((segment.b.t - a.t) * HERMITE5_MAX);
        if (speed > cap) segment.av = [(a.v[0] * cap) / speed, (a.v[1] * cap) / speed];
      }
      segs.push(segment);
      if (segment.free && !segment.rest) bound(segment, k - 1);
    }
  }

  const fallback: Vec = K.length ? K[0]!.p : [256, 192];
  const segAt = (t: number): Segment | null => {
    if (segs.length === 0) return null;
    let lo = 0;
    let hi = segs.length - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (segs[m]!.a.t <= t) lo = m;
      else hi = m - 1;
    }
    return segs[lo]!;
  };
  const at = (t: number): Vec => {
    const s = segAt(t);
    return s ? evalSeg(s, t) : fallback;
  };

  // ---- 5. samples: a grid, every keypoint, and each slider's own tracking grid and checks
  const times = new Set<number>();
  const interval = run.interval;
  if (K.length && final) {
    const t0 = Math.ceil(K[0]!.t / interval) * interval;
    const t1 = K[K.length - 1]!.t;
    for (let t = t0; t <= t1; t += interval) times.add(t);
  }
  if (final) for (const kp of K) times.add(kp.t);
  for (const s of objs) {
    if (s.kind !== 'slider' || !final) continue;
    for (let t = s.t + 8; t < s.end; t += 8) times.add(t);
    for (const t of s.checks) times.add(t);
  }
  const sorted = [...times].sort((p, q) => p - q);
  // Nothing after the last keypoint (a slider's grid may go on after it is left).
  const last = K.length ? K[K.length - 1]!.t : Number.NEGATIVE_INFINITY;
  const moves: [number, number, number][] = [];
  let si = 0;
  for (const t of sorted) {
    if (t > last) break;
    while (si + 1 < segs.length && segs[si + 1]!.a.t <= t) si++;
    const p = segs.length ? evalSeg(segs[si]!, t) : fallback;
    moves.push([t, p[0], p[1]]);
  }
  const end = cur && endKp ? { t: cur.t, p: endKp.p } : null;
  return { moves, at, leaves, end };
}
