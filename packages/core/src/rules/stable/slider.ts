/**
 * Stable's slider rules as far as the engine models them: a slider is
 * tracked while any key is held and the cursor is on the ball (within the
 * follow circle once tracked), every scoring point is judged at its own time
 * from the tracking, and the slider's result is the share of points hit.
 */

import { distanceSquared } from '../../math.ts';
import type { SliderEventKind } from '../../objects/types.ts';
import type { BaseResult, HitResult } from '../results.ts';
import type { SliderRules, SliderTracker, TrackingSample } from '../types.ts';
import { sliderPointsResult } from './judgement.ts';

/** While a slider is tracked, the cursor may stray this many radii from the ball. */
export const SLIDER_FOLLOW_SCALE = 2.4;

/** Tracked: a key is held and the cursor is within reach of the ball. */
function isTracking(sample: TrackingSample): boolean {
  if (sample.keys.length === 0) return false;
  const reach = sample.radius * (sample.tracking ? SLIDER_FOLLOW_SCALE : 1);
  return distanceSquared(sample.cursor, sample.ball) <= reach * reach;
}

/** Every slider is tracked the same way and keeps no state, so one tracker serves all. */
const TRACKER: SliderTracker = { isTracking };

/**
 * Result of a tick, repeat or tail. Ticks and repeats count towards the
 * combo; a missed tail keeps it.
 */
function pointResult(kind: SliderEventKind, hit: boolean): HitResult {
  if (kind === 'tail') return hit ? 'sliderTailHit' : 'ignoreMiss';
  return hit ? 'largeTickHit' : 'largeTickMiss';
}

/** A head is only hit or missed; its timing does not matter. */
function headResult(result: BaseResult): HitResult {
  return result === 0 ? 'largeTickMiss' : 'largeTickHit';
}

export const stableSliderRules: SliderRules = {
  headResult,
  pointTiming: (_slider, point) => ({ time: point.time }),
  createTracker: () => TRACKER,
  pointResult: ({ point, tracking }) => pointResult(point.kind, tracking),
  result: sliderPointsResult,
};
