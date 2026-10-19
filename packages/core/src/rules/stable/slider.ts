/**
 * Stable's slider rules: a slider is tracked while a key that may track it
 * is held and the cursor is on the ball (within the follow circle once
 * tracked); a tick, repeat or tail is hit when the slider is tracked at the
 * frame that judges it and has been since the point's time; the slider's
 * result is the share of points hit.
 */

import { distanceSquared } from '../../math.ts';
import type { Slider, SliderEvent, SliderEventKind } from '../../objects/types.ts';
import type { BaseResult, HitResult } from '../results.ts';
import type { InputSource } from '../../types.ts';
import type { SliderRules, SliderTracker, TrackingSample } from '../types.ts';
import { sliderPointsResult } from '../slider-result.ts';
import { stableBallPosition } from './ball.ts';
import { stableSliderTime } from './times.ts';

/** While a slider is tracked, the cursor may stray this many radii from the ball. */
export const SLIDER_FOLLOW_SCALE = 2.4;

function sameKeys(a: readonly InputSource[], b: readonly InputSource[]): boolean {
  return a.length === b.length && a.every((source) => b.includes(source));
}

/**
 * Stable's tracking of one slider. The cursor has to be within the radius
 * of the ball (2.4 radii once tracked), compared with `<`, and a key has to
 * be held, with one exception that keeps a key from tracking a slider it
 * did not start on.
 *
 * The slider remembers the keys that own it: the key that clicked its head
 * (or the keys held when its head was missed), and otherwise the key that
 * went down when it was first held, or the keys held then. Every key is
 * good, except right after a "roll back": the held keys went from A to
 * both to A again (another key went down and up while A stayed held). Then
 * only an owner among the held keys tracks. When nothing is held the
 * slider has no owner; while a single key (or set) is held without a roll
 * back, the newest key takes over.
 */
class StableSliderTracker implements SliderTracker {
  private owner: readonly InputSource[] | null = null;
  private last: TrackingSample | null = null;

  isTracking(sample: TrackingSample): boolean {
    this.last = sample;
    const { keys, heldBefore } = sample;
    if (keys.length === 0) {
      this.owner = null;
      return false;
    }
    const rolledBack =
      heldBefore.length === 2 && heldBefore[0]!.length >= 2 && sameKeys(heldBefore[1]!, keys);
    if (this.owner === null || (keys.length < 2 && !rolledBack)) this.owner = ownerOf(sample);
    // Every key is good except right after a roll back, when only an owner
    // among the held keys tracks. (With more than two sources, keys that
    // went down together while the owner let go track without owning it.)
    const owner = this.owner;
    const keyGood =
      !rolledBack || (owner !== null && keys.some((source) => owner.includes(source)));
    if (!keyGood) return false;
    const reach = sample.tracking ? sample.radius * SLIDER_FOLLOW_SCALE : sample.radius;
    return distanceSquared(sample.cursor, sample.ball) < reach * reach;
  }

  headJudged(source: InputSource | null): void {
    if (source !== null) this.owner = [source];
    else if (this.last !== null) this.owner = ownerOf(this.last);
  }
}

/** The keys that take a slider over: the first that went down at this frame, or those held. */
function ownerOf(sample: TrackingSample): readonly InputSource[] | null {
  const first = sample.pressed[0];
  if (first !== undefined) return [first];
  return sample.keys.length > 0 ? sample.keys : null;
}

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

/** Stable judges the tail this long before the slider's end (but never before its middle). */
const TAIL_LENIENCY = 36;

/**
 * When stable judges a tick, repeat or tail, in whole milliseconds (see
 * `stableSliderTime`): ticks and repeats at their time; the tail at
 * `max(start + trunc(duration / 2), end - 36)`, with the start and the
 * duration truncated and the end as `stableSliderTime`. Points are judged in their
 * order on the slider, so a tail that comes before the last tick (a tick
 * less than 36 ms before the end) waits for it.
 */
function pointTime(slider: Slider, point: SliderEvent): number {
  if (point.kind !== 'tail') return stableSliderTime(point.time);
  const half = Math.trunc(Math.trunc(slider.endTime - slider.time) / 2);
  let time = Math.max(
    Math.trunc(slider.time) + half,
    stableSliderTime(slider.endTime) - TAIL_LENIENCY,
  );
  for (const other of slider.events) {
    if (other.kind === 'tick' || other.kind === 'repeat') {
      time = Math.max(time, stableSliderTime(other.time));
    }
  }
  return time;
}

export const stableSliderRules: SliderRules = {
  headResult,
  pointTiming: (slider, point) => ({ time: pointTime(slider, point) }),
  endTime: (slider) => stableSliderTime(slider.endTime),
  createTracker: () => new StableSliderTracker(),
  followScale: SLIDER_FOLLOW_SCALE,
  ballPosition: stableBallPosition,
  pointResult: ({ slider, point, tracking, trackingSince }) =>
    pointResult(
      point.kind,
      tracking && trackingSince !== null && trackingSince <= pointTime(slider, point),
    ),
  headAfterEnd: 'missed',
  result: sliderPointsResult,
};
