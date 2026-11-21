/**
 * The easing curves of animations and `transition()`: CSS's `linear`, `ease`, `ease-in`,
 * `ease-out`, `ease-in-out`, `cubic-bezier(a, b, c, d)` and `steps(n)`, and a few of the
 * application's own (among them the back curves, which a name gives with the usual overshoot and
 * a call `out-back(s)` with the overshoot `s`). An easing maps the progress 0–1 of an interval to the share 0–1 of the
 * change that is made (it may overshoot).
 */

export type Easing = (progress: number) => number;

/** The curve of CSS's `cubic-bezier(x1, y1, x2, y2)`. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): Easing {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const xAt = (s: number): number => ((ax * s + bx) * s + cx) * s;
  const yAt = (s: number): number => ((ay * s + by) * s + cy) * s;
  const slopeAt = (s: number): number => (3 * ax * s + 2 * bx) * s + cx;
  return (progress) => {
    if (progress <= 0) return 0;
    if (progress >= 1) return 1;
    // Newton's method, then bisection where the slope is too flat to trust it.
    let s = progress;
    for (let i = 0; i < 8; i++) {
      const error = xAt(s) - progress;
      if (Math.abs(error) < 1e-7) return yAt(s);
      const slope = slopeAt(s);
      if (Math.abs(slope) < 1e-6) break;
      s -= error / slope;
    }
    let low = 0;
    let high = 1;
    s = progress;
    for (let i = 0; i < 40; i++) {
      const error = xAt(s) - progress;
      if (Math.abs(error) < 1e-7) break;
      if (error > 0) high = s;
      else low = s;
      s = (low + high) / 2;
    }
    return yAt(s);
  };
}

/** CSS's `steps(n)`: `n` equal jumps, each at the end of its step. */
export function steps(count: number): Easing {
  const n = Math.max(1, Math.floor(count));
  return (progress) => (progress >= 1 ? 1 : Math.floor(Math.max(0, progress) * n) / n);
}

/** The overshoot the bare names `in-back`, `out-back` and `in-out-back` use. */
const BACK = 1.70158;
/** Starts by pulling back before it goes forward, by `overshoot`. */
export function inBack(overshoot: number): Easing {
  return (t) => (overshoot + 1) * t ** 3 - overshoot * t ** 2;
}

/** Goes beyond the end by `overshoot` and comes back: `1 + (s + 1)(t - 1)³ + s(t - 1)²`. */
export function outBack(overshoot: number): Easing {
  return (t) => 1 + (overshoot + 1) * (t - 1) ** 3 + overshoot * (t - 1) ** 2;
}

/** `in-back` over the first half and `out-back` over the second; the overshoot is scaled 1.525. */
export function inOutBack(overshoot: number): Easing {
  const c = overshoot * 1.525;
  return (t) =>
    t < 0.5
      ? ((2 * t) ** 2 * ((c + 1) * 2 * t - c)) / 2
      : ((2 * t - 2) ** 2 * ((c + 1) * (2 * t - 2) + c) + 2) / 2;
}

/** The back curves a call `name(s)` makes, by name. */
export const BACK_CURVES: Readonly<Record<string, (overshoot: number) => Easing>> = Object.freeze(
  Object.assign(Object.create(null) as Record<string, (overshoot: number) => Easing>, {
    'in-back': inBack,
    'out-back': outBack,
    'in-out-back': inOutBack,
  }),
);

const ELASTIC = (2 * Math.PI) / 3;

const NAMED: Readonly<Record<string, Easing>> = Object.freeze(
  Object.assign(Object.create(null) as Record<string, Easing>, {
    linear: (t: number) => t,
    ease: cubicBezier(0.25, 0.1, 0.25, 1),
    'ease-in': cubicBezier(0.42, 0, 1, 1),
    'ease-out': cubicBezier(0, 0, 0.58, 1),
    'ease-in-out': cubicBezier(0.42, 0, 0.58, 1),
    'in-quad': (t: number) => t * t,
    'out-quad': (t: number) => t * (2 - t),
    'out-cubic': (t: number) => 1 - (1 - t) ** 3,
    'out-quint': (t: number) => 1 - (1 - t) ** 5,
    'in-back': inBack(BACK),
    'out-back': outBack(BACK),
    'in-out-back': inOutBack(BACK),
    'out-elastic': (t: number) =>
      t <= 0 ? 0 : t >= 1 ? 1 : 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * ELASTIC) + 1,
  }),
);

/** The easing named `name` (see `EASING_NAMES`); undefined for any other name. */
export function namedEasing(name: string): Easing | undefined {
  return NAMED[name];
}
