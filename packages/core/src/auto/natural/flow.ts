/**
 * How much speed the natural cursor carries through a hit, and in which
 * direction: the velocity at a keypoint between the way in and the way out.
 */

import { clamp, lerp } from '../../math.ts';
import type { Vec } from './types.ts';

/** How much slower sharp turns are taken at bow 0.5 (see `hitTangent`). */
const TURN_DAMP = 0.7;
const FLOW_PTS: readonly number[] = [0.7, 0.8, 0.26, 0.32];

/** Human speed carried through a hit, as a fraction of the Catmull-Rom tangent, by time to the neighbours. */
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
  const li = Math.hypot(si[0], si[1]);
  const lo = Math.hypot(so[0], so[1]);
  const speed = (li * ho + lo * hi) / (hi + ho);
  if (speed < 1e-9) return [0, 0];
  const w = gapIn <= 125 ? 0.3 : gapIn >= 200 ? 0.9 : lerp(0.3, 0.9, (gapIn - 125) / 75);
  const ui: Vec = li > 1e-9 ? [si[0] / li, si[1] / li] : [0, 0];
  const uo: Vec = lo > 1e-9 ? [so[0] / lo, so[1] / lo] : [0, 0];
  const wd: Vec = [(1 - w) * ui[0] + w * uo[0], (1 - w) * ui[1] + w * uo[1]];
  const wl = Math.hypot(wd[0], wd[1]);
  // Rounded turn: the bisector (ui + uo) is the direction at the apex of a U.
  let bis: Vec = [ui[0] + uo[0], ui[1] + uo[1]];
  let bl = Math.hypot(bis[0], bis[1]);
  if (bl < 0.05) {
    // an exact reversal: turn to the hinted side (the ball's way, or a random side)
    const hint: Vec = sideHint ?? [-ui[1], ui[0]];
    bis = hint;
    bl = Math.hypot(hint[0], hint[1]) || 1;
  }
  const cos = ui[0] * uo[0] + ui[1] * uo[1];
  const turn = Math.acos(clamp(cos, -1, 1)); // 0..pi
  const k = clamp((turn - Math.PI / 2) / (Math.PI / 3), 0, 1); // 90 deg -> 0, 150 deg and more -> 1
  const ks = k * k * (3 - 2 * k);
  const a1: Vec = wl > 1e-9 ? [wd[0] / wl, wd[1] / wl] : [bis[0] / bl, bis[1] / bl];
  const d: Vec = [lerp(a1[0], bis[0] / bl, ks), lerp(a1[1], bis[1] / bl, ks)];
  const dl = Math.hypot(d[0], d[1]);
  if (dl < 1e-9) return [0, 0];
  let mag = speed * Math.min(1.2, flowFactor(gap) * 2 * o.flow) * extra;
  // Sharp turns are taken slower (a wide loop is not human): damping 0.7 at bow 0.5, none at bow 1.
  if (li > 1e-9 && lo > 1e-9) {
    mag *= lerp(1, (1 + cos) / 2, clamp(TURN_DAMP * 2 * (1 - o.bow), 0, 1));
  }
  return [(d[0] / dl) * mag, (d[1] / dl) * mag];
}
