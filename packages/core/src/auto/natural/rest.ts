/**
 * Rests of the natural cursor: where the next object is not known yet, the
 * cursor slows down, then drifts and wanders until it may set off.
 */

import { clamp, lerp } from '../../math.ts';
import { P_DRIFT, P_WANDER, naturalRandom } from './random.ts';
import { PLAYFIELD_MARGIN } from './types.ts';
import type { BuildContext, Keypoint, RestCurve, Vec } from './types.ts';

const TAU = Math.PI * 2;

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
/** Shortest and longest time (real ms) to slow down to rest. */
export const COAST_MIN = 100;
const COAST_MAX = 250;
/** How far (radii) the cursor may coast while slowing down to rest. */
export const COAST_RADII = 0.4;

/** Position of a rest at `t` (not before its start). */
export function restAt(c: RestCurve, t: number): Vec {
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

/**
 * The rest that keypoint `kp` departs from, which began at keypoint `prev`
 * (the one before): slow down from its velocity over 100 to 250 real ms,
 * coasting at most half a radius (that velocity was capped for this), then
 * drift and wander. The keypoint takes the rest's position and velocity.
 */
export function settleRest(kp: Keypoint, prev: Keypoint, context: BuildContext): void {
  const { run, options: o, seed, rate } = context;
  const R = run.radius;
  const driftCap = 4 * o.drift; // px
  const v = prev.v ?? [0, 0];
  const speed = Math.hypot(v[0], v[1]);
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
  const da = naturalRandom(seed, key, P_DRIFT, 2) * TAU;
  const drift: Vec = [Math.cos(da) * driftCap, Math.sin(da) * driftCap];
  let wander: RestCurve['wander'] = null;
  if (o.wander > 0) {
    // Within a radius of where the rest began (so within the chord bound
    // whatever comes next) and within the playfield margin.
    const room = Math.min(
      R - Math.hypot(sp[0] - prev.p[0], sp[1] - prev.p[1]) - driftCap - 1,
      PLAYFIELD_MARGIN - 1 - driftCap + Math.min(sp[0], 512 - sp[0], sp[1], 384 - sp[1]),
    );
    const [f0, f1] = WANDER_FREQ;
    wander = {
      amp: Math.max(0, Math.min(WANDER_RADII * R * Math.sqrt(o.wander), room)),
      ramp: WANDER_RAMP * rate,
      f: [0, 1, 2, 3].map((j) => lerp(f0, f1, naturalRandom(seed, key, P_WANDER, j)) / rate),
      ph: [0, 1, 2, 3].map((j) => naturalRandom(seed, key, P_WANDER, j + 4) * TAU),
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
}
