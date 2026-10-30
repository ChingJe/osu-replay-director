/**
 * How a scene moves over its time: the card's own entrance and exit, and each element's
 * appearance. All of it is a pure function of the scene time, so that a scene looks the same
 * however it is played, sought or exported.
 *
 * A scene shorter than its template's `idealMs` runs its elements' timing faster by
 * `duration / idealMs`, so that everything still appears; the card's entrance and exit keep
 * their length.
 */

import type { SceneMotion, SceneTemplate } from '@ord/core';

export function clampUnit(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Cubic ease-out. */
export function easeOut(u: number): number {
  return 1 - (1 - u) ** 3;
}

/** Ease-out that overshoots a little before settling (the grade's pop). */
export function backOut(u: number): number {
  const c = 1.5;
  return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2;
}

/**
 * The template time at `sceneTime` of a scene lasting `duration`: the scene time itself, or for
 * a scene shorter than `idealMs` the scene time stretched to the ideal length (every element's
 * delay and duration are scaled by `duration / idealMs`).
 */
export function templateTime(sceneTime: number, duration: number, idealMs: number): number {
  if (duration >= idealMs || duration <= 0) return sceneTime;
  return (sceneTime * idealMs) / duration;
}

/** How far an element has appeared, 0–1, linear: from its delay over its duration. */
export function motionProgress(motion: SceneMotion, time: number): number {
  if (motion.durationMs <= 0) return time >= motion.delayMs ? 1 : 0;
  return clampUnit((time - motion.delayMs) / motion.durationMs);
}

/** An element's look while it appears: opacity, offset (frame pixels) and scale. */
export interface MotionLook {
  alpha: number;
  dx: number;
  dy: number;
  scale: number;
}

/** How far a rising element starts below its place, and a sliding one beside it. */
const RISE_PX = 34;
const SLIDE_PX = 50;

/**
 * The look of an element `progress` (linear) through its appearance: it fades in while it rises
 * from below, slides in from the side of the frame it is on (`fromRight` for an element in the
 * right half), or grows from 94 %.
 */
export function motionLook(
  effect: SceneMotion['effect'],
  progress: number,
  fromRight: boolean,
): MotionLook {
  const p = easeOut(clampUnit(progress));
  const look: MotionLook = { alpha: p, dx: 0, dy: 0, scale: 1 };
  if (effect === 'rise') look.dy = (1 - p) * RISE_PX;
  else if (effect === 'slide') look.dx = (fromRight ? 1 : -1) * (1 - p) * SLIDE_PX;
  else if (effect === 'scale') look.scale = 0.94 + 0.06 * p;
  return look;
}

/**
 * How much of the card shows at `sceneTime` of a scene lasting `duration` (its alpha in
 * {@link cardLook}): the layout's elements drawn over the scene fade in and out with it.
 */
export function cardAlpha(
  template: Pick<SceneTemplate, 'inMs' | 'outMs'>,
  sceneTime: number,
  duration: number,
): number {
  return cardLook(template, sceneTime, duration).alpha;
}

/**
 * The whole card at `sceneTime`: it fades in and grows from 96 % over `inMs`, and fades out over
 * the last `outMs`, growing very slightly as it goes.
 */
export function cardLook(
  template: Pick<SceneTemplate, 'inMs' | 'outMs'>,
  sceneTime: number,
  duration: number,
): { alpha: number; scale: number } {
  const entrance = template.inMs > 0 ? easeOut(clampUnit(sceneTime / template.inMs)) : 1;
  const exit = template.outMs > 0 ? clampUnit((duration - sceneTime) / template.outMs) : 1;
  return {
    alpha: Math.min(entrance, exit),
    scale: (0.96 + 0.04 * entrance) * (1 + 0.015 * (1 - exit)),
  };
}
