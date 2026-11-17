/**
 * Which object a click goes to under lazer's rules, and what it does: the
 * default `StartTimeOrderedHitPolicy`, or the classic note lock of
 * `LegacyHitPolicy` (the Classic mod).
 *
 * Ported from osu!lazer's `StartTimeOrderedHitPolicy`, `LegacyHitPolicy`,
 * `DrawableHitCircle`, `DrawableSliderHead`, `OsuHitWindows` and
 * `OsuModClassic` (Copyright (c) ppy Pty Ltd <contact@ppy.sh>, MIT Licence).
 */

import type { HitObject } from '../../objects/types.ts';
import { NOTELOCK_LENIENCY, clickTarget } from '../click-target.ts';
import { MISS_WINDOW } from '../hit-windows.ts';
import type { BaseResult } from '../results.ts';
import type { ClickContext, ClickResolution, HitWindows } from '../types.ts';

/** How lazer's clicks work for one set of mods. */
export interface LazerClickOptions {
  /**
   * The Classic mod's `classic_note_lock`: stable's note lock, and a slider
   * head that keeps taking clicks (to no effect) until its slider is over,
   * so that the objects under it do not get them.
   */
  readonly classicNoteLock: boolean;
  /**
   * The Classic mod's `no_slider_head_accuracy`: a click on a slider head
   * is a hit or a miss, never too early to count.
   */
  readonly classicHeads: boolean;
  /**
   * With the classic note lock, a click this far or farther from the
   * object's time only shakes it (200 ms less with Autopilot).
   */
  readonly hittableRange: number;
}

/**
 * Result of a click with timing error `error`: 300, 100, 50, a miss (0)
 * within the miss window, or null when it is too early to count.
 */
function resultFor(error: number, windows: Readonly<HitWindows>): BaseResult | null {
  const distance = Math.abs(error);
  if (distance <= windows.hit300) return 300;
  if (distance <= windows.hit100) return 100;
  if (distance <= windows.hit50) return 50;
  if (distance <= MISS_WINDOW) return 0;
  return null;
}

/** `resultFor` of a click on `target`: a classic slider head always gets one. */
function clickResult(
  target: HitObject,
  error: number,
  context: ClickContext,
  options: LazerClickOptions,
): BaseResult | null {
  const result = resultFor(error, context.hitWindows);
  if (result === null && options.classicHeads && target.kind === 'slider') return 0;
  return result;
}

/** A judged click: hit with `result`, or missed when it is 0. */
function judged(
  target: HitObject,
  result: BaseResult,
  missedBefore?: readonly HitObject[],
): ClickResolution {
  return {
    target,
    action: result === 0 ? 'miss' : 'hit',
    result,
    ...(missedBefore && missedBefore.length > 0 ? { missedBefore } : {}),
  };
}

/**
 * `StartTimeOrderedHitPolicy`: a click on an object is blocked (it shakes)
 * while the last circle or slider head that starts before it is unjudged
 * and its time has not come; objects at the same time can be hit together.
 * A click too early to count shakes too. A slider head that shakes shakes the
 * whole slider with it (`DrawableSliderHead.Shake` and `DrawableSlider.Shake` in
 * osu.Game.Rulesets.Osu of osu!lazer). A click that judges the object
 * misses every unjudged circle and slider head that starts before it.
 */
function startTimeOrdered(
  context: ClickContext,
  index: number,
  options: LazerClickOptions,
): ClickResolution {
  const { objects, clickedAt } = context;
  const target = objects[index]!;
  let blocking: HitObject | null = null;
  for (let j = index - 1; j >= 0 && blocking === null; j--) {
    const object = objects[j]!;
    if (object.kind !== 'spinner' && object.time < target.time) blocking = object;
  }
  if (blocking !== null && context.isPending(blocking) && clickedAt < blocking.time) {
    return { target, action: 'shake', reason: 'notelock' };
  }
  const result = clickResult(target, clickedAt - target.time, context, options);
  if (result === null) return { target, action: 'shake', reason: 'early' };
  const missedBefore: HitObject[] = [];
  for (let j = context.firstPending; j < index; j++) {
    const object = objects[j]!;
    if (object.time < target.time && context.isPending(object)) missedBefore.push(object);
  }
  return judged(target, result, missedBefore);
}

/**
 * `LegacyHitPolicy`, stable's note lock as lazer models it:
 *
 * 1. A circle right after an unfinished stacked object takes the click to
 *    no effect.
 * 2. A click too early to count shakes.
 * 3. Any earlier unfinished object that ends more than
 *    `NOTELOCK_LENIENCY` before the clicked object starts makes it shake.
 * 4. A click `hittableRange` or more from the object's time shakes it.
 */
function legacy(
  context: ClickContext,
  index: number,
  options: LazerClickOptions,
): ClickResolution | null {
  const { objects, clickedAt } = context;
  const target = objects[index]!;
  if (target.kind === 'slider' && !context.isPending(target)) {
    // A head already judged keeps taking clicks until its slider is over,
    // to no effect: the objects under it do not get them.
    return null;
  }
  const previous = objects[index - 1];
  if (
    target.kind === 'circle' &&
    previous !== undefined &&
    previous.stackHeight > 0 &&
    !context.isFinished(previous)
  ) {
    return null;
  }
  const result = clickResult(target, clickedAt - target.time, context, options);
  if (result === null) return { target, action: 'shake', reason: 'early' };
  for (let j = context.firstUnfinished; j < index; j++) {
    const object = objects[j]!;
    if (!context.isFinished(object) && object.endTime + NOTELOCK_LENIENCY < target.time) {
      return { target, action: 'shake', reason: 'notelock' };
    }
  }
  if (Math.abs(target.time - clickedAt) >= options.hittableRange) {
    return { target, action: 'shake', reason: 'early' };
  }
  return judged(target, result);
}

/**
 * Lazer's `resolveClick`: the click goes to the first visible object under
 * the cursor that can take it (an unjudged circle or slider head; with the
 * classic note lock also the head of a slider that is not over), then the
 * hit policy decides.
 */
export function lazerClickResolver(
  options: LazerClickOptions,
): (context: ClickContext) => ClickResolution | null {
  return (context) => {
    const takes = options.classicNoteLock
      ? (object: HitObject) =>
          context.isPending(object) || (object.kind === 'slider' && !context.isFinished(object))
      : (object: HitObject) => context.isPending(object);
    const from = options.classicNoteLock ? context.firstUnfinished : context.firstPending;
    const index = clickTarget(context, from, takes);
    if (index < 0) return null;
    return options.classicNoteLock
      ? legacy(context, index, options)
      : startTimeOrdered(context, index, options);
  };
}
