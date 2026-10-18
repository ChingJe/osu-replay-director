/**
 * Follow points: how many there are between two objects, where, and their
 * animation.
 *
 * Pure functions of time and play state: no display objects, no allocation.
 * Functions that produce several values write into an `out` object supplied
 * by the caller.
 *
 * The timings follow osu!stable as reproduced by osu!lazer's legacy follow points
 * (Copyright (c) ppy Pty Ltd, MIT Licence; see THIRD_PARTY_NOTICES.md).
 */

import { easeOutQuad, progress } from './easing.ts';

/** Distance between follow points in osu! pixels. */
const FOLLOW_POINT_SPACING = 32;
/** How long before its fade-out a follow point starts to appear (at AR <= 10.33). */
const FOLLOW_POINT_PREEMPT = 800;

/** Number of follow points between two objects `distance` osu! pixels apart. */
export function followPointCount(distance: number): number {
  const first = FOLLOW_POINT_SPACING * 1.5;
  const limit = distance - FOLLOW_POINT_SPACING;
  if (!(limit > first)) return 0;
  return Math.ceil((limit - first) / FOLLOW_POINT_SPACING);
}

/** Position of follow point `k` as a fraction of the way from the first object to the second. */
export function followPointFraction(k: number, distance: number): number {
  return (FOLLOW_POINT_SPACING * 1.5 + FOLLOW_POINT_SPACING * k) / distance;
}

/** Time a follow point starts fading out: it leads the way from one object to the next. */
export function followPointFadeOutTime(
  fraction: number,
  previousEndTime: number,
  nextStartTime: number,
): number {
  return previousEndTime + fraction * (nextStartTime - previousEndTime);
}

/** Preempt of follow points, shortened like the approach time on very high AR. */
export function followPointPreempt(objectPreempt: number): number {
  return FOLLOW_POINT_PREEMPT * Math.min(1, objectPreempt / 450);
}

export interface FollowPointState {
  alpha: number;
  scale: number;
  /**
   * Fraction of the full distance the point is still behind its final
   * position (0.1 when it appears, 0 once settled).
   */
  lag: number;
}

/**
 * State of a follow point.
 *
 * @param fadeDuration The fade-in of the object the points lead to.
 * @param animate Whether the point slides and shrinks into place; stable does
 *   this for single-frame follow points only.
 */
export function followPoint(
  out: FollowPointState,
  time: number,
  fadeInTime: number,
  fadeOutTime: number,
  fadeDuration: number,
  animate: boolean,
): FollowPointState {
  out.scale = 1;
  out.lag = 0;
  if (time < fadeInTime) {
    out.alpha = 0;
    return out;
  }
  const appear = progress(time, fadeInTime, fadeDuration);
  out.alpha = Math.min(appear, 1 - progress(time, fadeOutTime, fadeDuration));
  if (animate) {
    const eased = easeOutQuad(appear);
    out.scale = 1.5 - 0.5 * eased;
    out.lag = 0.1 * (1 - eased);
  }
  return out;
}
