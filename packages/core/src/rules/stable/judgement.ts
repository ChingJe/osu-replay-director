/**
 * Stable's judging of circles, slider heads and sliders: hit windows,
 * results from timing errors, notelock and slider results.
 *
 * The hit windows are shared with lazer (see `hit-windows.ts`).
 */

import { NOTELOCK_LENIENCY, clickTarget } from '../click-target.ts';
import { MISS_WINDOW, resultWindows } from '../hit-windows.ts';
import { stableEndTime } from './times.ts';
import type { HitObject } from '../../objects/types.ts';
import { sliderPointsResult } from '../slider-result.ts';
import type { BaseResult } from '../results.ts';
import type { ClickContext, ClickResolution, HitWindows, SliderJudgementState } from '../types.ts';

/**
 * Hit windows at the given OD. Stable compares whole-millisecond timing
 * errors with `<`. A circle or slider head is missed once a frame comes
 * later than its time plus the whole-millisecond 50 window: a frame exactly
 * there could still click it (as a miss) first.
 */
export function hitWindows(overallDifficulty: number): HitWindows {
  const windows = resultWindows(overallDifficulty);
  return { ...windows, missAfter: windows.hit50 + 1 };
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

/**
 * A click this far (or farther) from an object's time only shakes it, even
 * when nothing locks it; a closer one outside the 50 window is a miss.
 */
export const HITTABLE_RANGE = MISS_WINDOW;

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
  const { time, objects, firstUnfinished, hitWindows } = context;
  const i = clickTarget(context, firstUnfinished, (object) => context.isPending(object));
  if (i < 0) return null;
  const target = objects[i]!;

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
