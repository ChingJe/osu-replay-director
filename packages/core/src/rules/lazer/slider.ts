/**
 * Lazer's sliders: tracking, the timing and results of the head, ticks,
 * repeats and tail, and the late head's judgement of the points it passed.
 *
 * Ported from osu!lazer's `SliderInputManager`, `DrawableSlider`,
 * `DrawableSliderHead`, `SliderTailCircle`, `SliderEventGenerator` and
 * `OsuModStrictTracking`, with the update order of osu!framework's
 * `CompositeDrawable` (Copyright (c) ppy Pty Ltd <contact@ppy.sh>, MIT
 * Licence).
 */

import { sliderBallPositionAt } from '../../objects/slider.ts';
import type { Slider, SliderEvent } from '../../objects/types.ts';
import { TAIL_LENIENCY } from '../../objects/slider-events.ts';
import type { InputSource, Vec2 } from '../../types.ts';
import { sliderPointsResult } from '../slider-result.ts';
import { isHit } from '../results.ts';
import type { HitResult } from '../results.ts';
import type { LazerSliderStyle } from './judgements.ts';
import type {
  PassedPointsContext,
  PassedPointsResolution,
  SliderJudgementState,
  SliderRules,
  SliderTracker,
  TrackingSample,
} from '../types.ts';

/** While a slider is tracked, the cursor may stray this many radii from the ball (a float). */
const FOLLOW_AREA = Math.fround(2.4);

/**
 * How far from the ball the cursor may be: one radius, or `FOLLOW_AREA`
 * radii (`expanded`), in single precision as lazer has it.
 */
function followReach(radius: number, expanded: boolean): number {
  const reach = Math.fround(radius);
  return expanded ? Math.fround(reach * FOLLOW_AREA) : reach;
}

/** Whether `cursor` is within `reach` of `point`, the boundary included, in single precision. */
function withinReach(cursor: Readonly<Vec2>, point: Readonly<Vec2>, reach: number): boolean {
  const dx = Math.fround(Math.fround(cursor.x) - Math.fround(point.x));
  const dy = Math.fround(Math.fround(cursor.y) - Math.fround(point.y));
  const squared = Math.fround(Math.fround(dx * dx) + Math.fround(dy * dy));
  return squared <= Math.fround(reach * reach);
}

/** Whether `cursor` is within the follow area (`expanded` or not) of the ball at `time`. */
function inFollowArea(
  slider: Slider,
  time: number,
  cursor: Readonly<Vec2>,
  radius: number,
  expanded: boolean,
): boolean {
  return withinReach(cursor, sliderBallPositionAt(slider, time), followReach(radius, expanded));
}

/**
 * Lazer's tracking of one slider (`SliderInputManager`): a held key and
 * the cursor within the radius of the ball (2.4 radii once tracked).
 *
 * Once the head was clicked with a key, only that key tracks until a
 * frame before which no other key was held; from the following frame on,
 * any key does. This keeps a key held from before the slider, with another
 * tapping its head, from tracking it. The slider is evaluated once per
 * frame the engine plays: a replay frame, or one of lazer's updates
 * between replay frames (see `framesWithUpdates`), as lazer evaluates it
 * once per update.
 */
class LazerSliderTracker implements SliderTracker {
  private readonly slider: Slider;
  /** The key of the first click on the head (lazer's `HitAction`). */
  private hitAction: InputSource | null = null;
  /** From after this time any key tracks; null until then. */
  private acceptAnyKeyAfter: number | null = null;
  private lastFrame = -1;
  private lastTime = Number.NaN;
  private lastTracking = false;

  constructor(slider: Slider) {
    this.slider = slider;
  }

  isTracking(sample: TrackingSample): boolean {
    if (sample.frame === this.lastFrame && sample.time === this.lastTime) {
      return this.lastTracking;
    }
    this.lastFrame = sample.frame;
    this.lastTime = sample.time;
    const { hitAction } = this;
    if (hitAction === null) this.acceptAnyKeyAfter = null;
    else this.checkAnyKey(sample.time, sample.previousKeys);
    const onlyHitAction =
      hitAction !== null &&
      (this.acceptAnyKeyAfter === null || sample.time <= this.acceptAnyKeyAfter);
    const keyHeld = onlyHitAction ? sample.keys.includes(hitAction) : sample.keys.length > 0;
    this.lastTracking =
      keyHeld &&
      inFollowArea(this.slider, sample.time, sample.cursor, sample.radius, sample.tracking);
    return this.lastTracking;
  }

  headClicked(source: InputSource, time: number, previousKeys: readonly InputSource[]): void {
    this.hitAction ??= source;
    // Lazer checks every frame the slider is alive, also before it starts.
    this.checkAnyKey(time, previousKeys);
  }

  frameBeforeStart(time: number, previousKeys: readonly InputSource[]): void {
    this.checkAnyKey(time, previousKeys);
  }

  /** From the first frame that began without another key held, any key tracks. */
  private checkAnyKey(time: number, previousKeys: readonly InputSource[]): void {
    const { hitAction } = this;
    if (this.acceptAnyKeyAfter !== null || hitAction === null) return;
    if (!previousKeys.some((source) => source !== hitAction)) this.acceptAnyKeyAfter = time;
  }
}

/** When lazer judges a nested object: a tick or repeat at its time, the tail at the slider's end. */
function nestedTime(slider: Slider, point: SliderEvent): number {
  return point.kind === 'tail' ? slider.endTime : point.time;
}

/**
 * `PostProcessHeadJudgement`: a head hit with the cursor within the
 * expanded follow area judges the points it passed: all hit when each lies
 * within that area of the cursor, otherwise all missed. The slider then
 * counts as tracked when they were all hit, or when the cursor is on the
 * ball. Otherwise (or for a missed head) nothing happens here.
 */
function passedPointsResults(
  context: PassedPointsContext,
  results: (point: SliderEvent, hit: boolean) => HitResult,
): PassedPointsResolution | null {
  const { slider, time, cursor, radius } = context;
  if (!isHit(context.headResult) || !inFollowArea(slider, time, cursor, radius, true)) {
    return null;
  }
  const reach = followReach(radius, true);
  const allInRange = context.points.every((point) =>
    withinReach(cursor, sliderBallPositionAt(slider, nestedTime(slider, point)), reach),
  );
  return {
    results: context.points.map((point) => results(point, allInRange)),
    tracking: allInRange || inFollowArea(slider, time, cursor, radius, false),
  };
}

/** The non-classic slider: hit when any of its points is. */
function anyPointHit(state: SliderJudgementState): HitResult {
  return state.results.some((result) => result !== null && isHit(result))
    ? 'ignoreHit'
    : 'ignoreMiss';
}

/**
 * Lazer's slider rules for sliders judged in `style`. With the Classic
 * mod's `no_slider_head_accuracy` the head is only hit or missed, the tail
 * leaves the combo alone and the slider is judged by the share of its
 * points hit, as in stable. Otherwise the head is judged like a circle,
 * the tail adds to the combo and the slider itself is ignored. With Strict
 * Tracking, losing the slider misses the tail (seen one update late), and
 * a missed tail breaks the combo. Sliders are tracked from when they
 * appear.
 */
export function lazerSliderRules(style: LazerSliderStyle): SliderRules {
  const classic = style === 'classic';
  const pointResult = (point: SliderEvent, hit: boolean): HitResult => {
    if (point.kind !== 'tail') return hit ? 'largeTickHit' : 'largeTickMiss';
    switch (style) {
      case 'classic':
        return hit ? 'smallTickHit' : 'smallTickMiss';
      case 'strict':
        return hit ? 'sliderTailHit' : 'largeTickMiss';
      case 'strictCircleTail':
        return hit ? 300 : 0;
      case 'default':
        return hit ? 'sliderTailHit' : 'ignoreMiss';
    }
  };
  return {
    headResult: (result) => (classic ? (result === 0 ? 'largeTickMiss' : 'largeTickHit') : result),
    // Nothing is judged before the head. The tail is judged by the first
    // tracked evaluation from 36 ms before the slider's end, once every tick
    // and repeat is; at the end at the latest.
    pointTiming: (slider, point) =>
      point.kind === 'tail'
        ? { time: slider.endTime, earlyFrom: slider.endTime - TAIL_LENIENCY, afterHead: true }
        : { time: point.time, afterHead: true },
    createTracker: (slider) => new LazerSliderTracker(slider),
    followScale: FOLLOW_AREA,
    pointResult: ({ point, tracking }) => pointResult(point, tracking),
    passedPointsResults: (context) => passedPointsResults(context, pointResult),
    headAfterEnd: 'clickable',
    // `SliderInputManager` updates the tracking from when the slider is
    // alive, before its start too.
    trackBeforeStart: true,
    // Strict Tracking (`OsuModStrictTracking`) watches
    // `DrawableSlider.Tracking`, which the slider copies from its
    // `SliderInputManager` in its own update; osu!framework updates a
    // drawable before its children (`CompositeDrawable.UpdateSubTree`), so
    // the copy is of the input manager's previous update: one update late.
    missTailWhenTrackingLost: style === 'strict' || style === 'strictCircleTail',
    result: classic ? sliderPointsResult : anyPointHit,
  };
}
