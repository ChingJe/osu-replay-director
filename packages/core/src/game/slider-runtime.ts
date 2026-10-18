/**
 * A slider while the engine plays it: its mutable state and whether the
 * cursor tracks its ball. Scoring stays with the engine.
 */

import { sliderBallPositionAt } from '../objects/slider.ts';
import type { Slider } from '../objects/types.ts';
import type { Vec2 } from '../types.ts';
import type { SliderState } from './types.ts';
import { distanceSquared } from './vector.ts';

/** While a slider is tracked, the cursor may stray this many radii from the ball. */
export const SLIDER_FOLLOW_SCALE = 2.4;

/**
 * Slider tracking is re-evaluated at every input, at every scoring point and
 * on a fixed grid of this many milliseconds counted from the slider's start
 * (the ball moves even when the cursor does not). The grid is fixed rather
 * than tied to `advance` calls so that results do not depend on frame rate.
 */
export const SLIDER_TRACKING_INTERVAL = 8;

type MutableSliderState = {
  -readonly [K in keyof Omit<SliderState, 'points'>]: SliderState[K];
} & { points: (boolean | null)[] };

export interface SliderRuntime {
  readonly slider: Slider;
  readonly state: MutableSliderState;
  readonly headIndex: number;
  readonly tailIndex: number;
  /** The slider's end time has passed. */
  ended: boolean;
  /** Next time on the tracking grid, `Infinity` once past the slider's end. */
  nextCheck: number;
}

export function createSliderRuntime(slider: Slider): SliderRuntime {
  return {
    slider,
    state: {
      kind: 'slider',
      result: null,
      judgedTime: null,
      points: slider.events.map(() => null),
      headJudgedTime: null,
      tracking: false,
    },
    headIndex: slider.events.findIndex((event) => event.kind === 'head'),
    tailIndex: slider.events.findIndex((event) => event.kind === 'tail'),
    ended: false,
    nextCheck: Number.POSITIVE_INFINITY,
  };
}

/** The slider starts: its tracking grid begins one interval after its start. */
export function startSlider(slider: SliderRuntime): void {
  const firstCheck = slider.slider.time + SLIDER_TRACKING_INTERVAL;
  slider.nextCheck = firstCheck < slider.slider.endTime ? firstCheck : Number.POSITIVE_INFINITY;
}

/** Moves on to the next time on the tracking grid. */
export function advanceTrackingGrid(slider: SliderRuntime): void {
  slider.nextCheck += SLIDER_TRACKING_INTERVAL;
  if (slider.nextCheck >= slider.slider.endTime) slider.nextCheck = Number.POSITIVE_INFINITY;
}

/** The slider's end time has passed. */
export function endSlider(slider: SliderRuntime): void {
  slider.ended = true;
  slider.nextCheck = Number.POSITIVE_INFINITY;
}

/**
 * Whether the slider is tracked at `time` (within its lifetime): a key is
 * held and the cursor is on the ball, or within the follow circle when it
 * was already tracked.
 */
export function isTracked(
  slider: SliderRuntime,
  held: boolean,
  cursor: Readonly<Vec2>,
  radius: number,
  time: number,
): boolean {
  if (!held) return false;
  const reach = radius * (slider.state.tracking ? SLIDER_FOLLOW_SCALE : 1);
  const ball = sliderBallPositionAt(slider.slider, time);
  return distanceSquared(cursor, ball) <= reach * reach;
}
