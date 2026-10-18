/**
 * How Auto's cursor moves: the options, their normalisation and the small
 * helpers the styles share. The styles themselves are played in `auto.ts`.
 */

import type { Vec2 } from '../types.ts';

/**
 * - `'lazer'`: a straight line between objects that starts fast and slows
 *   down on approach (lazer's Auto).
 * - `'dancer'`: a curve that leaves along the direction the cursor came from
 *   (a slider's direction at its end) and arrives heading for the object
 *   after.
 * - `'natural'`: modelled on a human player's cursor; see
 *   `natural-cursor.ts`.
 */
export type AutoCursorStyle = 'lazer' | 'dancer' | 'natural';

export const AUTO_CURSOR_STYLES: readonly AutoCursorStyle[] = ['lazer', 'dancer', 'natural'];

/**
 * Auto's cursor. Everything but `style` only matters for `'natural'`;
 * fractions are 0 to 1.
 */
export interface AutoCursorOptions {
  readonly style?: AutoCursorStyle;
  /** Speed carried through the hits: 0 almost stops on every note, 1 doubles it (at most 1.2 times). */
  readonly flow?: number;
  /** 0: arrive just in time; 1: arrive quickly and wait for the beat. */
  readonly arrival?: number;
  /** Spread of the landing spots: 0 the centre, 1 a standard deviation of 0.4 radii. */
  readonly scatter?: number;
  /** 0.5: the curve's own bend; above, a sideways arc; below, slower sharp turns. */
  readonly bow?: number;
  /** Slider follow: 0 loose (lag, window, lean), 1 on the ball until the slider ends. */
  readonly follow?: number;
  /** Small wobble while moving and slow drift while waiting. */
  readonly drift?: number;
  /**
   * While waiting for the next object to appear: 0 nearly still (drift
   * only), 1 a slow, aimless wander of up to about half a radius.
   */
  readonly wander?: number;
  /** Positive integer: the same seed gives the same motion. */
  readonly seed?: number;
}

/**
 * Defaults of `normalizeAutoCursor`. The style defaults to `'lazer'` here;
 * an application may choose another default for its users.
 */
export const AUTO_CURSOR_DEFAULTS: Readonly<Required<AutoCursorOptions>> = {
  style: 'lazer',
  flow: 0.5,
  arrival: 0,
  scatter: 0.5,
  bow: 0.5,
  follow: 0.5,
  drift: 0.5,
  wander: 0.5,
  seed: 1,
};

/** Largest seed; larger ones are clamped to it. */
const SEED_MAX = 2 ** 31 - 1;

/**
 * Fills in and clamps Auto cursor options: an unknown style gives the
 * default, fractions are clamped to 0..1, the seed is rounded and clamped to
 * 1..2^31-1, and anything that is not a finite number gives the default.
 * Unknown fields are ignored.
 */
export function normalizeAutoCursor(value: unknown): Required<AutoCursorOptions> {
  const source = (typeof value === 'object' && value !== null ? value : {}) as Record<
    string,
    unknown
  >;
  const defaults = AUTO_CURSOR_DEFAULTS;
  const fraction = (key: Exclude<keyof AutoCursorOptions, 'style' | 'seed'>): number => {
    const raw = source[key];
    if (typeof raw !== 'number' || !Number.isFinite(raw)) return defaults[key];
    return Math.min(1, Math.max(0, raw));
  };
  const style = source.style;
  const seed = source.seed;
  return {
    style: AUTO_CURSOR_STYLES.includes(style as AutoCursorStyle)
      ? (style as AutoCursorStyle)
      : defaults.style,
    flow: fraction('flow'),
    arrival: fraction('arrival'),
    scatter: fraction('scatter'),
    bow: fraction('bow'),
    follow: fraction('follow'),
    drift: fraction('drift'),
    wander: fraction('wander'),
    seed:
      typeof seed === 'number' && Number.isFinite(seed)
        ? Math.min(SEED_MAX, Math.max(1, Math.round(seed)))
        : defaults.seed,
  };
}

export type Point = Readonly<Vec2>;

export const point = (x: number, y: number): Vec2 => ({ x, y });
export const sub = (a: Point, b: Point): Vec2 => point(a.x - b.x, a.y - b.y);
export const add = (a: Point, b: Point): Vec2 => point(a.x + b.x, a.y + b.y);
export const scale = (a: Point, k: number): Vec2 => point(a.x * k, a.y * k);
export const length = (a: Point): number => Math.hypot(a.x, a.y);
export const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
export const lerp = (a: number, b: number, u: number): number => a + (b - a) * u;
export const lerpPoint = (a: Point, b: Point, u: number): Vec2 =>
  point(lerp(a.x, b.x, u), lerp(a.y, b.y, u));
export const clamp = (value: number, low: number, high: number): number =>
  Math.max(low, Math.min(high, value));

/** Unit vector of `a`; (0, 0) for a zero vector. */
export function normalize(a: Point): Vec2 {
  const l = length(a) || 1;
  return point(a.x / l, a.y / l);
}

export function cubicBezier(p0: Point, p1: Point, p2: Point, p3: Point, u: number): Vec2 {
  const v = 1 - u;
  const a = v * v * v;
  const b = 3 * v * v * u;
  const c = 3 * v * u * u;
  const d = u * u * u;
  return point(
    a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    a * p0.y + b * p1.y + c * p2.y + d * p3.y,
  );
}
