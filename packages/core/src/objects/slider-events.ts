/**
 * Timing of a slider and its scoring points (ticks, repeats, tail).
 *
 * Ported from osu!lazer's `Slider.ApplyDefaultsToSelf`,
 * `LegacyRulesetExtensions.GetPrecisionAdjustedBeatLength` and
 * `SliderEventGenerator` (Copyright (c) ppy Pty Ltd, MIT Licence). The order
 * of floating-point operations is kept as it decides whether a tick that falls
 * exactly on a boundary exists.
 */

import type { SliderEventKind } from './types.ts';

/** Distance in osu! pixels a slider travels per beat at multiplier 1 and velocity 1. */
const BASE_SCORING_DISTANCE = 100;

/** The tail is judged this long before the slider ends (unless that is before its midpoint). */
export const TAIL_LENIENCY = 36;

/** Ticks closer than this many milliseconds of travel to the end of a span are not generated. */
const MIN_TICK_TIME_FROM_END = 10;

/** Sliders longer than this still only get ticks up to this distance. */
const MAX_TICK_LENGTH = 100000;

/** A slider gets no more ticks than this; real ones have hundreds. */
const MAX_TICKS = 100_000;

export interface SliderTiming {
  /** osu! pixels per millisecond. */
  velocity: number;
  /** osu! pixels between ticks. */
  tickDistance: number;
}

export interface SliderTimingInput {
  /** Beat length of the red line in effect at the slider's start. */
  beatLength: number;
  /** Slider velocity multiplier in effect at the slider's start (0.1..10). */
  sliderVelocity: number;
  sliderMultiplier: number;
  sliderTickRate: number;
  formatVersion: number;
}

export function computeSliderTiming(input: SliderTimingInput): SliderTiming {
  // Stable stores the velocity as a negative beat length in single precision.
  const velocityAsBeatLength = -100 / input.sliderVelocity;
  const bpmMultiplier =
    velocityAsBeatLength < 0
      ? Math.min(1000, Math.max(10, Math.fround(-velocityAsBeatLength))) / 100
      : 1;

  const velocity =
    (BASE_SCORING_DISTANCE * input.sliderMultiplier) / (input.beatLength * bpmMultiplier);
  // Deliberately derived from the velocity instead of `100 * multiplier * sv`:
  // the rounding error this introduces matches stable.
  const scoringDistance = velocity * input.beatLength;

  // Before v8 the velocity multiplier did not change how far apart ticks are in time.
  const tickDistanceMultiplier = input.formatVersion < 8 ? 1 / input.sliderVelocity : 1;
  const tickDistance = (scoringDistance / input.sliderTickRate) * tickDistanceMultiplier;

  return { velocity, tickDistance };
}

export interface SliderEventDescriptor {
  kind: SliderEventKind;
  time: number;
  spanIndex: number;
  /** 0 = head end of the path, 1 = far end. */
  pathProgress: number;
}

/** Judgement time of the tail: 36 ms before the end, but never before the slider's midpoint. */
export function tailJudgeTime(startTime: number, spanDuration: number, spanCount: number): number {
  const totalDuration = spanCount * spanDuration;
  // Written as `final span start + span duration` to match stable's rounding.
  const finalSpanStartTime = startTime + (spanCount - 1) * spanDuration;
  return Math.max(startTime + totalDuration / 2, finalSpanStartTime + spanDuration - TAIL_LENIENCY);
}

/**
 * Generates the scoring points of a slider in generation order: head, then per
 * span its ticks (in time order) followed by the repeat that ends it, then the
 * tail. Ticks are always placed by distance from the head end of the path, so
 * on reversed spans they sit at the same positions and are passed in reverse.
 */
export function generateSliderEvents(
  startTime: number,
  spanDuration: number,
  velocity: number,
  tickDistance: number,
  totalDistance: number,
  spanCount: number,
): SliderEventDescriptor[] {
  const events: SliderEventDescriptor[] = [];
  const length = Math.min(MAX_TICK_LENGTH, totalDistance);
  const clampedTickDistance = Math.min(length, Math.max(0, tickDistance));
  const minDistanceFromEnd = velocity * MIN_TICK_TIME_FROM_END;

  let ticksLeft = MAX_TICKS;

  events.push({ kind: 'head', time: startTime, spanIndex: 0, pathProgress: 0 });

  for (let span = 0; span < spanCount; span++) {
    const spanStartTime = startTime + span * spanDuration;
    const reversed = span % 2 === 1;

    if (clampedTickDistance !== 0) {
      const ticks: SliderEventDescriptor[] = [];
      for (let d = clampedTickDistance; d <= length; d += clampedTickDistance) {
        if (d >= length - minDistanceFromEnd || ticksLeft-- <= 0) break;
        const pathProgress = d / length;
        const timeProgress = reversed ? 1 - pathProgress : pathProgress;
        ticks.push({
          kind: 'tick',
          time: spanStartTime + timeProgress * spanDuration,
          spanIndex: span,
          pathProgress,
        });
      }
      if (reversed) ticks.reverse();
      for (const tick of ticks) events.push(tick);
    }

    if (span < spanCount - 1) {
      events.push({
        kind: 'repeat',
        time: spanStartTime + spanDuration,
        spanIndex: span,
        pathProgress: (span + 1) % 2,
      });
    }
  }

  events.push({
    kind: 'tail',
    time: tailJudgeTime(startTime, spanDuration, spanCount),
    spanIndex: spanCount - 1,
    pathProgress: spanCount % 2,
  });

  return events;
}
