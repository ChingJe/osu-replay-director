/** Queries on a processed slider: where the ball is and which way it moves. */

import type { Vec2 } from '../types.ts';
import { pathAngleAt, pathPositionAt } from './slider-path.ts';
import type { Slider } from './types.ts';

export interface SliderSpanProgress {
  /** Span the ball is in, 0-based and at most `slides - 1`. */
  spanIndex: number;
  /** Position along the path: 0 = head end, 1 = far end. */
  pathProgress: number;
  /** True on spans travelled from the far end back to the head end. */
  reversed: boolean;
}

/**
 * Where the ball is at `time`, clamped to the slider's lifetime: before the
 * start it rests on the head, after the end on whichever end the slider
 * finishes at.
 */
export function sliderProgressAt(slider: Slider, time: number): SliderSpanProgress {
  const completion =
    slider.duration > 0 ? Math.min(1, Math.max(0, (time - slider.time) / slider.duration)) : 1;
  const spans = completion * slider.slides;
  const span = Math.floor(spans);
  const fraction = spans % 1;
  // At the very end `span` equals `slides`; its parity still tells which end
  // of the path the ball is at.
  const pathProgress = span % 2 === 1 ? 1 - fraction : fraction;
  const spanIndex = Math.min(span, slider.slides - 1);
  return { spanIndex, pathProgress, reversed: spanIndex % 2 === 1 };
}

/** Stacked position of the point at `pathProgress` (0 = head end, 1 = far end). */
export function sliderStackedPositionAtProgress(slider: Slider, pathProgress: number): Vec2 {
  const relative = pathPositionAt(slider.path, pathProgress);
  return {
    x: slider.stackedPosition.x + relative.x,
    y: slider.stackedPosition.y + relative.y,
  };
}

/** Stacked position of the slider ball at `time`. */
export function sliderBallPositionAt(slider: Slider, time: number): Vec2 {
  return sliderStackedPositionAtProgress(slider, sliderProgressAt(slider, time).pathProgress);
}

/**
 * Direction the ball travels in at `time`, as an angle in radians (0 = +x,
 * positive towards +y, i.e. clockwise on screen).
 */
export function sliderBallAngleAt(slider: Slider, time: number): number {
  const progress = sliderProgressAt(slider, time);
  const angle = pathAngleAt(slider.path, progress.pathProgress);
  return progress.reversed ? angle + Math.PI : angle;
}

/**
 * Direction a reverse arrow points in: back along the path, away from the end
 * it sits on. `atPathEnd` selects the arrow at the far end (shown for odd
 * repeats: first, third, ...) or the one at the head end.
 */
export function sliderReverseArrowAngle(slider: Slider, atPathEnd: boolean): number {
  return atPathEnd ? pathAngleAt(slider.path, 1) + Math.PI : pathAngleAt(slider.path, 0);
}
