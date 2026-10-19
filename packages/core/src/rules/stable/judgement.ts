/**
 * Stable's judging of circles, slider heads and sliders: hit windows,
 * results from timing errors, notelock and slider results.
 *
 * The hit window formulas follow osu!lazer's `OsuHitWindows` (Copyright (c)
 * ppy Pty Ltd, MIT Licence).
 */

import { distanceSquared } from '../../math.ts';
import { difficultyRange } from '../difficulty.ts';
import { stableEndTime } from './times.ts';
import type { HitObject } from '../../objects/types.ts';
import { isHit } from '../results.ts';
import type { BaseResult } from '../results.ts';
import type { ClickContext, ClickResolution, HitWindows, SliderJudgementState } from '../types.ts';

/**
 * One hit window: `floor(DifficultyRange(OD, ...)) - 0.5`, with OD in single
 * precision. Stable truncates the window to whole milliseconds and compares
 * whole-millisecond timing errors with `<`; half a millisecond less with `<`
 * is the same for whole milliseconds and keeps the boundary clear for others.
 */
function hitWindow(overallDifficulty: number, od0: number, od5: number, od10: number): number {
  return Math.floor(difficultyRange(Math.fround(overallDifficulty), od0, od5, od10)) - 0.5;
}

/**
 * Hit windows at the given OD. A circle or slider head is missed once a
 * frame comes later than its time plus the whole-millisecond 50 window: a
 * frame exactly there could still click it (as a miss) first.
 */
export function hitWindows(overallDifficulty: number): HitWindows {
  const hit50 = hitWindow(overallDifficulty, 200, 150, 100);
  return {
    hit300: hitWindow(overallDifficulty, 80, 50, 20),
    hit100: hitWindow(overallDifficulty, 140, 100, 60),
    hit50,
    missAfter: hit50 + 1,
  };
}

/**
 * Result of a click with timing error `error` (click time minus object time),
 * or null when it lies outside the 50 window.
 */
export function resultForTimingError(
  error: number,
  windows: Readonly<HitWindows>,
): BaseResult | null {
  const distance = Math.abs(error);
  if (distance < windows.hit300) return 300;
  if (distance < windows.hit100) return 100;
  if (distance < windows.hit50) return 50;
  return null;
}

/** The cursor is on the circle or slider head: within its radius, the boundary included. */
function isUnderCursor(context: ClickContext, object: HitObject): boolean {
  return distanceSquared(context.cursor, object.stackedPosition) <= context.radius * context.radius;
}

/**
 * Two objects closer in time than this are not locked behind each other:
 * an unfinished object only locks a later one that starts more than this
 * after the earlier one ends (a slider or spinner still going on allows
 * objects placed during it, "2B" beatmaps).
 */
export const NOTELOCK_LENIENCY = 3;

/**
 * A click this far (or farther) from an object's time only shakes it, even
 * when nothing locks it; a closer one outside the 50 window is a miss.
 */
export const HITTABLE_RANGE = 400;

/**
 * Whether an object no longer locks later ones at `time`: it has its
 * result, or it is a slider or spinner whose end is due by then (a frame
 * judges ends after its clicks, but its clicks already count them as over).
 */
function isOver(context: ClickContext, object: HitObject, time: number): boolean {
  if (context.isFinished(object)) return true;
  return object.kind !== 'circle' && stableEndTime(object) <= time;
}

/**
 * What a click does under stable's rules. The click goes to the first
 * object, in beatmap order, that is visible (from `preempt` before its
 * time), can still be clicked (a circle or slider head not judged yet) and
 * is under the cursor; objects not under the cursor let it pass. Then:
 *
 * 1. A circle right after an unfinished stacked object (stack height above
 *    0) takes the click without any effect, so that clicking a stack does
 *    not shake the objects beneath the top one.
 * 2. When any earlier object is unfinished (a circle not judged, a slider
 *    or spinner not ended; see `isOver`) and ends more than
 *    `NOTELOCK_LENIENCY` before the clicked object starts, the clicked
 *    object shakes (notelock).
 * 3. A click `HITTABLE_RANGE` or more from the object's time shakes it.
 * 4. Otherwise the object is judged by the timing error: 300, 100 or 50,
 *    or a miss outside the 50 window.
 *
 * Precondition: `objects` is sorted by time, as `processBeatmap`
 * guarantees. Spinners take no clicks.
 */
export function resolveClick(context: ClickContext): ClickResolution | null {
  const { time, objects, firstUnfinished, preempt, hitWindows } = context;
  for (let i = firstUnfinished; i < objects.length; i++) {
    const target = objects[i]!;
    if (target.time - preempt > time) break;
    if (!context.isPending(target) || !isUnderCursor(context, target)) continue;

    let previous: HitObject | null = null;
    for (let j = i - 1; j >= firstUnfinished; j--) {
      const object = objects[j]!;
      if (!isOver(context, object, time)) {
        previous = object;
        break;
      }
    }
    if (target.kind === 'circle' && previous !== null && previous.stackHeight > 0) return null;
    for (let j = firstUnfinished; j < i; j++) {
      const object = objects[j]!;
      if (isOver(context, object, time)) continue;
      if (object.endTime + NOTELOCK_LENIENCY < target.time) {
        return { target, action: 'shake', reason: 'notelock' };
      }
    }
    const error = time - target.time;
    if (Math.abs(error) >= HITTABLE_RANGE) return { target, action: 'shake', reason: 'early' };
    const result = resultForTimingError(error, hitWindows);
    return { target, action: result === null ? 'miss' : 'hit', result: result ?? 0 };
  }
  return null;
}

/** Result of a finished slider from the number of scoring points hit. */
export function sliderResult(hitCount: number, totalCount: number): BaseResult {
  if (hitCount >= totalCount) return 300;
  if (hitCount === 0) return 0;
  return hitCount * 2 >= totalCount ? 100 : 50;
}

/**
 * ScoreV2's slider result: `sliderPointsResult`, but no better than the
 * timing of a hit head (a head hit for a 100 makes the slider a 100 at
 * best).
 */
export function scoreV2SliderResult(state: SliderJudgementState): BaseResult {
  const result = sliderPointsResult(state);
  const head = state.headTiming;
  return head !== null && head > 0 && head < result ? head : result;
}

/** `sliderResult` of a finished slider's points (head included). */
export function sliderPointsResult(state: SliderJudgementState): BaseResult {
  let hitCount = 0;
  for (const result of state.results) if (result !== null && isHit(result)) hitCount++;
  return sliderResult(hitCount, state.results.length);
}
