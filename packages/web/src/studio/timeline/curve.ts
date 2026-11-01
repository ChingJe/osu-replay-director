/**
 * The curves of the keyframes as the interface offers them: the presets (linear, ease in, ease out,
 * ease in-out, hold), which preset a stored curve is, the shape of a keyframe's diamond, and the
 * two handles of a cubic Bézier curve (their limits and rounding, the path they draw).
 */

import { CURVE_PRESETS } from '@ord/core/edit';
import type { Curve } from '@ord/core/edit';

export type PresetId = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'hold';

/** The presets in the order the editor lists them. */
export const CURVE_CHOICES: readonly { id: PresetId; label: string; curve: Curve }[] = [
  { id: 'linear', label: 'Linear', curve: [...CURVE_PRESETS.linear] },
  { id: 'easeIn', label: 'Ease in', curve: [...CURVE_PRESETS.easeIn] },
  { id: 'easeOut', label: 'Ease out', curve: [...CURVE_PRESETS.easeOut] },
  { id: 'easeInOut', label: 'Ease in-out', curve: [...CURVE_PRESETS.easeInOut] },
  { id: 'hold', label: 'Hold', curve: 'hold' },
];

/** What a curve may hold: x of a handle within 0–1, y within −0.5 to 1.5 (a little overshoot). */
export const HANDLE_LIMITS = Object.freeze({
  x: { min: 0, max: 1 },
  y: { min: -0.5, max: 1.5 },
});

/** A curve's numbers are kept to hundredths. */
const roundCurve = (value: number): number => Math.round(value * 100) / 100;

/** The preset a curve is exactly, or `custom`. */
export function presetOf(curve: Curve): PresetId | 'custom' {
  for (const choice of CURVE_CHOICES) {
    if (choice.curve === 'hold') {
      if (curve === 'hold') return 'hold';
    } else if (curve !== 'hold' && choice.curve.every((value, index) => value === curve[index])) {
      return choice.id;
    }
  }
  return 'custom';
}

/**
 * The shape of the diamond of a keyframe by the curve that leaves it: `hold` is a square, a
 * straight (linear) one a sharp diamond, any other a rounded one.
 */
export function curveShape(curve: Curve): 'hold' | 'linear' | 'ease' {
  if (curve === 'hold') return 'hold';
  return curve[0] === curve[1] && curve[2] === curve[3] ? 'linear' : 'ease';
}

/**
 * `curve` with the handle `which` (0: after the key, 1: before the next) at (`x`, `y`), kept
 * within the limits and rounded; a `hold` curve starts again from linear.
 */
export function withHandle(curve: Curve, which: 0 | 1, x: number, y: number): Curve {
  const next: [number, number, number, number] =
    curve === 'hold' ? [...CURVE_PRESETS.linear] : [curve[0], curve[1], curve[2], curve[3]];
  const clamp = (value: number, { min, max }: { min: number; max: number }): number =>
    roundCurve(Math.min(max, Math.max(min, value)));
  next[which * 2] = clamp(x, HANDLE_LIMITS.x);
  next[which * 2 + 1] = clamp(y, HANDLE_LIMITS.y);
  return next;
}

/** `curve` with its number `index` (0–3: x1, y1, x2, y2) set to `value`, within the limits. */
export function withNumber(curve: Curve, index: number, value: number): Curve {
  const base: [number, number, number, number] =
    curve === 'hold' ? [...CURVE_PRESETS.linear] : [curve[0], curve[1], curve[2], curve[3]];
  const which = (index >> 1) as 0 | 1;
  return index % 2 === 0
    ? withHandle(base, which, value, base[which * 2 + 1]!)
    : withHandle(base, which, base[which * 2]!, value);
}

/** The plot square of the curve editor's drawing: its corners in the drawing's units. */
export interface CurvePlot {
  readonly left: number;
  readonly bottom: number;
  readonly size: number;
}

/** The drawing's point of the curve's point (`x`, `y`) (y up). */
export function plotPoint(plot: CurvePlot, x: number, y: number): [number, number] {
  return [plot.left + plot.size * x, plot.bottom - plot.size * y];
}

/** The curve's point of a point of the drawing (the handle a drag is on). */
export function curvePoint(plot: CurvePlot, px: number, py: number): [number, number] {
  return [(px - plot.left) / plot.size, (plot.bottom - py) / plot.size];
}

/** The SVG path of a curve over `plot`: a step for hold, else the cubic Bézier. */
export function curvePath(curve: Curve, plot: CurvePlot): string {
  const at = (x: number, y: number): string => plotPoint(plot, x, y).join(',');
  if (curve === 'hold') return `M${at(0, 0)}L${at(1, 0)}L${at(1, 1)}`;
  return `M${at(0, 0)}C${at(curve[0], curve[1])} ${at(curve[2], curve[3])} ${at(1, 1)}`;
}
