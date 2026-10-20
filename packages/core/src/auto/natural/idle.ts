/**
 * Waiting with nothing to press yet, as a random process rather than a
 * choice among set moves (measured on top players' waits from leaving one
 * object to the next one's appearance, at 60 Hz, on the training maps):
 *
 * - The hand switches between quiet stretches and short active ones. Active
 *   (0.3 px/ms or more) about a quarter of the time (median 0.21 to 0.32 by
 *   the wait's length; per player 0.07 to 0.57, 10th to 90th percentile),
 *   in stretches of about 70 ms (median; 250 ms at the 90th percentile)
 *   between quiet ones of about 70 ms median but up to 600 ms and more
 *   (90th percentile), longer the longer the wait.
 * - Most active in the first half second (0.59 of the time), about a
 *   quarter of the time after that, a little more again in the last second
 *   before the next object appears (0.33).
 * - Moving, the velocity changes quickly and irregularly: its correlation
 *   from frame to frame (60 Hz) is about 0.85, 0.6 two frames on, 0.1 to
 *   0.3 four frames on and about 0 after eight (out and back): the heading
 *   turns about 0.2 radians a frame (median) and keeps turning the same way
 *   only a little (correlation 0.26 from frame to frame). Now and then it
 *   circles, with the radius, speed and centre wandering; about half the
 *   players do, each always the same way round.
 * - Quiet, it creeps slowly (0.1 px/ms median in short waits, under 0.02
 *   in waits of 10 s or more), and often stops dead: in waits of 10 s or
 *   more about a third of the frames repeat the position exactly (a pen
 *   lifted out of range, or held without any tremor), runs of 0.7 s
 *   (median) to 6 s (90th percentile); a habit some players have much more
 *   than others.
 * - Soon after leaving the object before, many get part of the way towards
 *   where the next object will be: 43 % of the way when it appears
 *   (median; 22 % and 62 % at the quartiles; here at most the cap of
 *   `gaps.ts`).
 *
 * Here, less active and smoother than measured (the measured activity and
 * turning look restless): the velocity follows
 * a random drive (a filtered noise, turned at a rate drawn per stretch,
 * and in circling stretches at a steady rate),
 * pulled back gently towards where the cursor rests; the stretches switch
 * by drawn durations. Every point is kept allowed by `limit` (within the
 * playfield, not past the cap on the progress towards the next object, and
 * no further from the object than it was left when it is near): a step
 * that would leave the allowed area stops at its edge, like a hand against
 * a wall, never pushed back. A wait that starts off the area (a slider
 * ending off the playfield, or momentum after the hit carrying the cursor
 * past the cap) first comes back to it, unhurried when the wait leaves
 * time for that, else as far as a quick move gets before the move to the
 * next object takes over.
 */

import { add, capLength, len, mul, rotate, sub } from './geometry.ts';
import { minimumJerk, table } from './interpolate.ts';
import { P_IDLE, gauss2, naturalRandom } from './random.ts';
import type { Context, Piece, State, Vec } from './types.ts';

const TAU = Math.PI * 2;

export interface IdleSpec {
  /** Where the wait starts and when it ends. */
  readonly from: State;
  readonly t1: number;
  /** Keys the randomness (the next object's index). */
  readonly key: number;
  /** Separates the draws of different waits keyed by the same object. */
  readonly stream: number;
  /** Where the anticipation goes (null: none). */
  readonly home: Vec | null;
  /** Keeps a point allowed (idempotent; convex allowed area). */
  readonly limit: (p: Vec) => Vec;
  /** Near an object: quieter, small moves only. */
  readonly calm: boolean;
  /** When (beatmap ms) the next object appears: players get livelier shortly before. */
  readonly appear: number;
}

/**
 * How long (real ms) an unhurried straight move of `distance` px takes
 * (the way back to the allowed area): players' flicks of 2.5 radii take
 * about 150 ms, longer ones longer. Its peak speed (1.875 times the mean
 * on a minimum-jerk move) stays under 1.9 px/ms however far it goes.
 */
export const flickTime = (distance: number): number => 90 + 1.0 * distance;
/** A minimum-jerk move's peak speed over its mean speed. */
const MIN_JERK_PEAK = 1.875;
/**
 * The fastest (px per real ms, at the peak) the cursor comes back to the
 * allowed area when the wait is too short for an unhurried return (about
 * a fast jump's speed).
 */
const RETURN_PEAK = 3;

/** Real ms between the steps of the process. */
const STEP = 1000 / 120;
/** Time constants (real ms) of the drive's noise and of the velocity following it. */
const DRIVE_TIME = 60;
const FOLLOW_TIME = 30;
/** The noise's time constant (real ms) in quiet stretches: the creep wanders slowly (players' turn about 0.04 radians a px, all told). */
const QUIET_DRIVE_TIME = 400;
/**
 * An active stretch's drive: a steady part one way (px per real ms,
 * median and log spread from stretch to stretch; players' bursts run 0.92
 * as far as their path, median) and the noise around it (px per real ms,
 * per axis).
 */
const ACTIVE_LEAD = 0.8;
const ACTIVE_LEAD_SPREAD = 0.6;
const ACTIVE_NOISE = 0.25;
/**
 * Active stretches (real ms, median and log spread); the first, carrying
 * on after the hit, longer (players settle 33 ms after the hit, median,
 * 400 ms at the 75th percentile).
 */
const ACTIVE_MS = 70;
const ACTIVE_SPREAD = 0.6;
const FIRST_ACTIVE_MS = 60;
const FIRST_ACTIVE_SPREAD = 1.4;
/**
 * Quiet stretches (real ms, median and log spread, for a player of
 * activity 1), longer later in a wait: by `QUIET_GROWTH` a second waited,
 * up to `QUIET_LONGEST_AFTER` s.
 */
const QUIET_MS = 240;
const QUIET_SPREAD = 1.2;
const QUIET_GROWTH = 0.15;
const QUIET_LONGEST_AFTER = 8;
/**
 * The first `SETTLE_MS` real ms after leaving and the last `COMEBACK_MS`
 * before the next object appears are livelier (quiet stretches shorter by
 * these factors).
 */
const SETTLE_MS = 500;
const SETTLE_QUIET = 0.5;
const COMEBACK_MS = 1500;
const COMEBACK_QUIET = 0.4;
/** Only in waits this long (real ms, to the appearance): shorter ones are lively throughout. */
const COMEBACK_AFTER = 3000;
/** The creep slows the longer the wait: halved after this many real ms. */
const DRIFT_HALF = 3000;
/** The turning rate (radians per real ms) of an active stretch's drive (standard deviation). */
const TURN_RATE = 0.0015;
/** Circling stretches: how long (real ms, median and log spread), a turn's time (real ms, median), and the drive's steady part (px per real ms). */
const CIRCLE_MS = 650;
const CIRCLE_SPREAD = 0.7;
const CIRCLE_TURN_MS = 300;
const CIRCLE_DRIVE = 0.7;
/** The spread (log) of a circling stretch's drive from stretch to stretch: small tight scribbles to wide circles. */
const CIRCLE_DRIVE_SPREAD = 0.6;
/** How fast the cursor is pulled back towards where it rests (real ms to cover the distance): active, and quiet. */
const PULL_ACTIVE = 600;
const PULL_QUIET = 400;
/** Quiet stretches this long (real ms) or more may stop dead (with the player's `liftShare`). */
const LIFT_FROM = 150;
/**
 * The anticipation: how soon after leaving it sets off (real ms, median),
 * how fast it is pulled there (real ms to cover the distance) and for how
 * long (real ms), and its drive's share of an active stretch's.
 */
const AIM_AFTER = 120;
const AIM_PULL = 110;
const AIM_MS = 3 * AIM_PULL;
const AIM_DRIVE = 0.4;
/** The fastest (px per real ms) the pull takes it: players' anticipation peaks at 0.8 px/ms (median), 2 px/ms at the 90th percentile. */
const PULL_FASTEST = 1.2;
/** Near an object: the drive's share of that elsewhere. */
const CALM = 0.3;
/**
 * Log spreads: of when the anticipation sets off, of how long it is pulled
 * there, and of a circling stretch's turn time.
 */
const AIM_AFTER_SPREAD = 0.7;
const AIM_MS_SPREAD = 0.3;
const CIRCLE_TURN_SPREAD = 0.3;
/** When it wakes before the next object appears: this share of `COMEBACK_MS` at least, the rest at random. */
const WAKE_EARLIEST = 0.3;
/**
 * Leaving slower than `PAUSE_BELOW` px per real ms, it first pauses (real
 * ms, median and log spread): players are still within 33 ms of leaving
 * in half the waits.
 */
const PAUSE_BELOW = 0.15;
const PAUSE_MS = 60;
const PAUSE_SPREAD = 0.8;
/** The share of such waits that start with the pause. */
const PAUSE_SHARE = 0.4;
/** The share of the first stretch's steady drive already in its noise (it leaves the object moving). */
const FIRST_NOISE_LEAD = 0.5;
/**
 * Real ms over which the tremor comes back after the cursor stopped dead
 * (it starts again from where it stopped); stops end at least this long
 * before the wait does.
 */
export const STILL_BLEND = 100;

/** The current stretch of a wait. */
interface Stretch {
  /** Real ms since the wait's start: when it began and when it ends. */
  readonly from: number;
  until: number;
  readonly active: boolean;
  /** The drive: its steady part (px per real ms; turned and spent as it goes), its turning (radians per real ms) and its noise's spread. */
  lead: Vec;
  readonly turn: number;
  readonly spread: number;
  /** Stopped dead (quiet stretches only). */
  lifted: boolean;
}

/** An active stretch from `from` to `until` (real ms), driven by `lead` turning at `turn`. */
function activeStretch(
  from: number,
  until: number,
  lead: Vec,
  turn: number,
  spread: number,
): Stretch {
  return { from, until, active: true, lead, turn, spread, lifted: false };
}

/** A quiet stretch from `from` to `until` (real ms): only noise of `spread`, or stopped dead. */
function quietStretch(from: number, until: number, spread: number, lifted: boolean): Stretch {
  return { from, until, active: false, lead: [0, 0], turn: 0, spread, lifted };
}

/** The draws of one wait, in a fixed order (see `idle`). */
interface Draws {
  draw(): number;
  normal(): number;
  normals(): Vec;
  lognormal(median: number, sigma: number): number;
}

function idleDraws(seed: number, key: number, stream: number): Draws {
  // Stream s uses 10^7 s + k (k counts every draw; gauss pairs take two).
  let k = 0;
  const base = stream * 10_000_000;
  const normals = (): Vec => {
    // gauss2(n) uses draws 2n and 2n + 1.
    const pair = gauss2(seed, key, P_IDLE, (base + k + (k & 1)) / 2);
    k += 2 + (k & 1);
    return pair;
  };
  const normal = (): number => normals()[0];
  return {
    draw: () => naturalRandom(seed, key, P_IDLE, base + k++),
    normal,
    normals,
    lognormal: (median, sigma) => median * Math.exp(sigma * normal()),
  };
}

/** The way back to the allowed area (beatmap ms and px) when a wait starts off it. */
interface WayBack {
  readonly t0: number;
  readonly t1: number;
  readonly a: Vec;
  readonly way: Vec;
}

/**
 * The way back from `p` at `t` to the allowed area: unhurried when the
 * wait (until `t1`) leaves time, else as far as a quick move gets.
 */
function wayBack(
  p: Vec,
  t: number,
  t1: number,
  limit: (p: Vec) => Vec,
  rate: number,
): WayBack | null {
  const target = limit(p);
  const off = len(sub(target, p));
  if (!(off > 0.5 && t1 > t)) return null;
  const dur = Math.min(flickTime(off) * rate, t1 - t);
  const way = capLength(sub(target, p), (RETURN_PEAK * dur) / rate / MIN_JERK_PEAK);
  return { t0: t, t1: t + dur, a: p, way };
}

/** The wait from `spec.from.t` to `spec.t1`. */
export function idle(context: Context, spec: IdleSpec): Piece {
  const { seed, rate, style } = context;
  const { from, t1, key, limit } = spec;
  const r = idleDraws(seed, key, spec.stream);

  const back = wayBack(from.p, from.t, t1, limit, rate);
  const start = back ? back.t1 : from.t;
  let p: Vec = back ? add(back.a, back.way) : from.p;
  const step = STEP * rate;
  const count = Math.max(0, Math.ceil((t1 - start) / step));
  const xs = new Float64Array(count + 1);
  const ys = new Float64Array(count + 1);
  xs[0] = p[0];
  ys[0] = p[1];
  /** Spans (beatmap ms) in which the position stops dead (between whole steps, where it is exactly constant). */
  const still: [number, number][] = [];
  /** Stops end in time for the tremor to come back before the wait ends. */
  const lastStill = (t1 - start) / rate - STILL_BLEND;
  const stop = (stretch: Stretch, to: number): void => {
    if (!stretch.lifted) return;
    stretch.lifted = false;
    const a = Math.ceil(stretch.from / STEP);
    const b = Math.floor(Math.min(to, lastStill) / STEP);
    if (b > a) still.push([start + a * step, start + b * step]);
  };

  // The process runs in real ms and px per real ms.
  let v: Vec = back ? [0, 0] : mul(from.v, rate);
  let rest: Vec = p;
  const home = spec.home && !spec.calm ? limit(spec.home) : null;
  const aimAt = home ? r.lognormal(AIM_AFTER, AIM_AFTER_SPREAD) : Number.POSITIVE_INFINITY;
  /** Until when (real ms since the start) it is pulled to `home`, once it has set off. */
  let aimUntil: number | undefined;
  const decays = [DRIVE_TIME, QUIET_DRIVE_TIME].map((ms) => {
    const d = Math.exp(-STEP / ms);
    return [d, Math.sqrt(1 - d * d)] as const;
  });
  const calm = spec.calm ? CALM : 1;
  /** When (real ms since the start) the next object appears. */
  const appears = (spec.appear - start) / rate;
  /** Waking up before it appears: a quiet stretch then ends (once, at a drawn time). */
  const waking = appears >= COMEBACK_AFTER;
  let wakeAt = waking
    ? appears - COMEBACK_MS * (WAKE_EARLIEST + (1 - WAKE_EARLIEST) * r.draw())
    : Number.POSITIVE_INFINITY;

  /** The stretch after one ending at `s`. */
  const nextStretch = (previous: Stretch, s: number): Stretch => {
    if (!previous.active) {
      if (!spec.calm && r.draw() < style.circleShare) {
        const until = s + r.lognormal(CIRCLE_MS, CIRCLE_SPREAD);
        const lead = rotate(
          [CIRCLE_DRIVE * Math.exp(CIRCLE_DRIVE_SPREAD * r.normal()), 0],
          r.draw() * TAU,
        );
        const way = style.circleCcw ? -1 : 1;
        const turn = (way * TAU) / r.lognormal(CIRCLE_TURN_MS, CIRCLE_TURN_SPREAD);
        return activeStretch(s, until, lead, turn, ACTIVE_NOISE);
      }
      const until = s + r.lognormal(ACTIVE_MS, ACTIVE_SPREAD);
      const size = calm * ACTIVE_LEAD * Math.exp(ACTIVE_LEAD_SPREAD * r.normal());
      const lead = rotate([size, 0], r.draw() * TAU);
      const turn = TURN_RATE * r.normal();
      return activeStretch(s, until, lead, turn, calm * ACTIVE_NOISE);
    }
    let median =
      (QUIET_MS / style.activity) * (1 + QUIET_GROWTH * Math.min(s / 1000, QUIET_LONGEST_AFTER));
    if (s < SETTLE_MS) median *= SETTLE_QUIET;
    if (waking && appears - s < COMEBACK_MS) median *= COMEBACK_QUIET;
    const length = r.lognormal(median, QUIET_SPREAD);
    const spread = style.drift / (1 + s / DRIFT_HALF);
    const lifted = length >= LIFT_FROM && r.draw() < style.liftShare;
    return quietStretch(s, s + length, spread, lifted);
  };

  // It leaves the object moving: an active stretch first (drawn like the
  // others, without turning), its noise starting at the velocity it left
  // with, so it carries on that way at first.
  const firstUntil = r.lognormal(FIRST_ACTIVE_MS, FIRST_ACTIVE_SPREAD);
  const firstLead = rotate(
    [calm * ACTIVE_LEAD * Math.exp(ACTIVE_LEAD_SPREAD * r.normal()), 0],
    r.draw() * TAU,
  );
  let stretch = activeStretch(0, firstUntil, firstLead, 0, calm * ACTIVE_NOISE);
  let noise: Vec = add(v, mul(firstLead, FIRST_NOISE_LEAD));
  if (len(v) < PAUSE_BELOW && r.draw() < PAUSE_SHARE) {
    // Left nearly still (after the slow end of a long move in): a short
    // pause first, then off.
    const until = r.lognormal(PAUSE_MS, PAUSE_SPREAD);
    stretch = quietStretch(0, until, 0, false);
    noise = [0, 0];
  }
  for (let j = 1; j <= count; j++) {
    const s = j * STEP;
    if (s >= wakeAt) {
      wakeAt = Number.POSITIVE_INFINITY;
      if (!stretch.active) stretch.until = Math.min(stretch.until, s);
    }
    while (s > stretch.until) {
      stop(stretch, stretch.until);
      stretch = nextStretch(stretch, stretch.until);
    }
    if (home && s >= aimAt && aimUntil === undefined) {
      // Setting off towards where the next object will be, in an active stretch.
      const far = len(sub(home, p));
      aimUntil =
        s + Math.max(AIM_MS, (2 * far) / PULL_FASTEST) * Math.exp(AIM_MS_SPREAD * r.normal());
      rest = home;
      stop(stretch, s);
      stretch = activeStretch(s, aimUntil, [0, 0], 0, AIM_DRIVE * ACTIVE_NOISE);
    }
    if (stretch.lifted) {
      v = [0, 0];
      noise = [0, 0];
    } else {
      const [gx, gy] = r.normals();
      stretch.lead = rotate(stretch.lead, stretch.turn * STEP);
      const [decay, fresh] = decays[stretch.active ? 0 : 1]!;
      const spread = stretch.spread * fresh;
      noise = add(mul(noise, decay), [spread * gx, spread * gy]);
      const u = add(stretch.lead, noise);
      const aiming = aimUntil !== undefined && s < aimUntil;
      const pullTime = aiming ? AIM_PULL : stretch.active ? PULL_ACTIVE : PULL_QUIET;
      const pull = capLength(mul(sub(rest, p), 1 / pullTime), PULL_FASTEST);
      v = add(v, mul(sub(add(u, pull), v), STEP / FOLLOW_TIME));
      const free = add(p, mul(v, STEP));
      const q = limit(free);
      if (len(sub(q, free)) > 1e-9) {
        // Against the edge of the allowed area the hand stops there (and
        // does not slide along it): this stretch's drive is spent.
        v = [0, 0];
        stretch.lead = [0, 0];
        noise = [0, 0];
      }
      p = q;
    }
    xs[j] = p[0];
    ys[j] = p[1];
  }
  stop(stretch, count * STEP);

  const at = (time: number): Vec => {
    if (back && time < back.t1) {
      const u0 = Math.max(0, (time - back.t0) / (back.t1 - back.t0));
      return add(back.a, mul(back.way, minimumJerk(u0)));
    }
    if (count === 0) return p;
    const x = Math.max(0, (time - start) / step);
    const j = Math.min(count - 1, Math.floor(x));
    const w = Math.min(1, x - j);
    return [xs[j]! + (xs[j + 1]! - xs[j]!) * w, ys[j]! + (ys[j + 1]! - ys[j]!) * w];
  };
  return { t0: from.t, t1, at, waiting: true, still };
}

/**
 * The progress towards the next object it anticipates, as a share of the
 * way: players' share when it appears (10th to 90th percentile -0.11 to
 * 0.77), cut at the cap.
 */
export function anticipation(u: number, cap: number): number {
  return Math.min(
    cap,
    table(
      [
        [0, -0.25],
        [0.1, -0.11],
        [0.25, 0.3],
        [0.5, 0.5],
        [0.75, 0.62],
        [0.9, 0.77],
        [1, 0.9],
      ],
      u,
    ),
  );
}
