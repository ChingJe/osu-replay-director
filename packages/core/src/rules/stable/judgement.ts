/**
 * Stable's judging of circles, slider heads and sliders: hit windows,
 * results from timing errors, notelock and slider results.
 *
 * The hit window formulas follow osu!lazer's `OsuHitWindows` (Copyright (c)
 * ppy Pty Ltd, MIT Licence).
 */

import type {
  ClickContext,
  ClickResolution,
  HitResult,
  HitWindows,
  SliderJudgementState,
} from '../types.ts';

/** Hit windows at the given OD. */
export function hitWindows(overallDifficulty: number): HitWindows {
  return {
    hit300: 80 - 6 * overallDifficulty,
    hit100: 140 - 8 * overallDifficulty,
    hit50: 200 - 10 * overallDifficulty,
  };
}

/**
 * A click this long (or longer) before an object's time is ignored and only
 * shakes the object; a closer one that is still outside the 50 window is a miss.
 */
export const EARLY_MISS_WINDOW = 400;

/**
 * Result of a click with timing error `error` (click time minus object time),
 * or null when it lies outside the 50 window.
 */
export function resultForTimingError(
  error: number,
  windows: Readonly<HitWindows>,
): HitResult | null {
  const distance = Math.abs(error);
  if (distance < windows.hit300) return 300;
  if (distance < windows.hit100) return 100;
  if (distance < windows.hit50) return 50;
  return null;
}

/**
 * What a click does under stable's notelock: only the earliest unjudged
 * circle or slider head can be hit; a click on a later, already visible one
 * shakes it.
 *
 * Precondition: `targets` is sorted by time, as `processBeatmap` guarantees.
 * Then the hit window deadlines judge targets in order and clicks only ever
 * judge the earliest unjudged one, so the judged targets always form a
 * prefix: every target before `first` is judged and every one after it is
 * unjudged. The notelock search relies on that and does not look back. It
 * still skips judged targets after `first`, a cheap guard so that a
 * hand-built, unsorted beatmap cannot make a click shake an object that has
 * already been judged.
 */
export function resolveClick(context: ClickContext): ClickResolution | null {
  const { time, targets, first, preempt, hitWindows } = context;
  const earliest = targets[first];
  if (!earliest) return null;

  if (context.isUnderCursor(earliest)) {
    const error = time - earliest.time;
    const result = resultForTimingError(error, hitWindows);
    if (result !== null) return { target: earliest, action: 'hit', result };
    if (error > -EARLY_MISS_WINDOW) {
      // Too early for the 50 window. (Too late cannot happen: the deadline
      // has already judged the object by then.)
      return { target: earliest, action: 'miss', result: 0 };
    }
    if (time >= earliest.time - preempt) {
      return { target: earliest, action: 'shake', reason: 'early' };
    }
    return null;
  }

  // Notelock: a click on a later, already visible object only shakes it. An
  // object is visible from `preempt` before its time on.
  for (let i = first + 1; i < targets.length; i++) {
    const object = targets[i]!;
    if (object.time - preempt > time) break;
    if (context.isPending(object) && context.isUnderCursor(object)) {
      return { target: object, action: 'shake', reason: 'notelock' };
    }
  }
  return null;
}

/** Result of a finished slider from the number of scoring points hit. */
export function sliderResult(hitCount: number, totalCount: number): HitResult {
  if (hitCount >= totalCount) return 300;
  if (hitCount === 0) return 0;
  return hitCount * 2 >= totalCount ? 100 : 50;
}

/** `sliderResult` of a finished slider's points. */
export function sliderPointsResult(state: SliderJudgementState): HitResult {
  let hitCount = 0;
  for (const point of state.points) if (point === true) hitCount++;
  return sliderResult(hitCount, state.points.length);
}
