/**
 * Animations of sliders: the body, the circles and reverse arrows at the
 * span ends, and the ticks.
 *
 * Pure functions of time and play state: no display objects, no allocation.
 * Functions that produce several values write into an `out` object supplied
 * by the caller.
 *
 * The timings follow osu!stable as reproduced by osu!lazer's legacy slider components
 * (Copyright (c) ppy Pty Ltd, MIT Licence; see THIRD_PARTY_NOTICES.md).
 */

import { HIDDEN_FADE_IN, HIT_FADE_OUT, HIT_SCALE, MISS_FADE_OUT, appearAlpha } from './circle.ts';
import type { PointJudgement } from '../types.ts';
import { clamp01, easeOutElasticHalf, easeOutQuad, easeOutQuint, progress } from './easing.ts';

/**
 * Alpha of a slider body. Normal: fades in like the head, stays until the
 * slider ends, then fades out. Hidden: fades in over `0.4 * preempt`, then
 * fades away (ease-out) until the slider ends.
 */
export function sliderBodyAlpha(
  time: number,
  startTime: number,
  endTime: number,
  preempt: number,
  fadeIn: number,
  hidden: boolean,
): number {
  const appearTime = startTime - preempt;
  if (time < appearTime) return 0;
  if (!hidden) {
    if (time <= endTime) return progress(time, appearTime, fadeIn);
    return 1 - progress(time, endTime, HIT_FADE_OUT);
  }
  const fadeInDuration = preempt * HIDDEN_FADE_IN;
  const fadeInEnd = appearTime + fadeInDuration;
  if (time < fadeInEnd) return progress(time, appearTime, fadeInDuration);
  return 1 - easeOutQuad(progress(time, fadeInEnd, endTime - fadeInEnd));
}

/**
 * When the circle (and reverse arrow) at the end of span `spanIndex` starts to
 * appear. The first one shows up a third of the preempt after the slider; each
 * later one when the ball last left that end (two spans before it is due).
 */
export function sliderEndAppearTime(
  spanIndex: number,
  sliderTime: number,
  spanDuration: number,
  preempt: number,
): number {
  if (spanIndex === 0) return sliderTime - (preempt * 2) / 3;
  return sliderTime + (spanIndex - 1) * spanDuration;
}

/** Reverse arrows pulse from this scale back to 1 every `ARROW_PULSE_PERIOD` ms. */
const ARROW_PULSE_SCALE = 1.3;
const ARROW_PULSE_PERIOD = 300;
/** Longest fade (in or out) of a reverse arrow; shorter on fast sliders. */
export const ARROW_FADE = 150;

export interface SliderEndState {
  circleAlpha: number;
  circleScale: number;
  arrowAlpha: number;
  arrowScale: number;
}

export function createSliderEndState(): SliderEndState {
  return { circleAlpha: 0, circleScale: 1, arrowAlpha: 0, arrowScale: 1 };
}

/** The slider head's Hidden fade, which the circles of all span ends share. */
export interface HiddenHeadFade {
  /** When the slider starts to appear (`slider.time - preempt`). */
  readonly appearTime: number;
  /** The beatmap's preempt. */
  readonly preempt: number;
}

/**
 * State of the circle and reverse arrow at the end of one span.
 *
 * Hidden only affects the circle, which then fades in and out on the slider
 * head's schedule whatever span it ends (so only ends that appear early are
 * seen at all). The reverse arrow is not affected by Hidden.
 *
 * @param appearTime From {@link sliderEndAppearTime}.
 * @param dueTime When the ball reaches this end.
 * @param fadeIn Fade-in of the circle: the object's fade-in for the first span end, 0 for later ones.
 * @param hiddenHead The head's fade under Hidden; null without Hidden.
 */
export function sliderEnd(
  out: SliderEndState,
  time: number,
  appearTime: number,
  dueTime: number,
  fadeIn: number,
  spanDuration: number,
  hiddenHead: HiddenHeadFade | null,
  judgement: PointJudgement,
): SliderEndState {
  if (time < appearTime) {
    out.circleAlpha = 0;
    out.circleScale = 1;
    out.arrowAlpha = 0;
    out.arrowScale = 1;
    return out;
  }
  const pulsePhase = ((time - appearTime) % ARROW_PULSE_PERIOD) / ARROW_PULSE_PERIOD;
  const pulse = 1 + (ARROW_PULSE_SCALE - 1) * (1 - easeOutQuad(pulsePhase));
  const arrowFade = Math.min(ARROW_FADE, spanDuration);
  /** Alpha before any hit/miss animation: of the circle, and of the arrow (never hidden). */
  const circleAt = (t: number): number =>
    hiddenHead
      ? appearAlpha(t, hiddenHead.appearTime, hiddenHead.preempt, 0, true)
      : progress(t, appearTime, fadeIn);
  const arrowAt = (t: number): number =>
    Math.min(progress(t, appearTime, fadeIn), progress(t, appearTime, arrowFade));

  if (judgement === null || time < dueTime) {
    out.circleAlpha = circleAt(time);
    out.circleScale = 1;
    out.arrowAlpha = arrowAt(time);
    out.arrowScale = pulse;
    return out;
  }

  const circleBase = circleAt(dueTime);
  const arrowBase = arrowAt(dueTime);
  const elapsed = time - dueTime;
  if (judgement === false) {
    const fade = 1 - progress(elapsed, 0, MISS_FADE_OUT);
    out.circleAlpha = circleBase * fade;
    out.circleScale = 1;
    out.arrowAlpha = arrowBase * fade;
    out.arrowScale = pulse;
    return out;
  }
  const p = progress(elapsed, 0, HIT_FADE_OUT);
  out.circleAlpha = circleBase * (1 - p);
  out.circleScale = 1 + (HIT_SCALE - 1) * easeOutQuad(p);
  const arrowP = easeOutQuad(progress(elapsed, 0, arrowFade * 2));
  out.arrowAlpha = arrowBase * (1 - arrowP);
  out.arrowScale = 1 + (HIT_SCALE - 1) * arrowP;
  return out;
}

/** Inclusive range of span indexes; empty when `last < first`. */
export interface SpanRange {
  first: number;
  last: number;
}

/**
 * Which span ends can be on screen `sinceStart` ms after the slider's start:
 * from the ones still animating out (`linger` ms after they were due) to the
 * next one coming up. At most `maxCount` are returned; on sliders whose spans
 * are much shorter than `linger` the oldest ones, nearly faded, are dropped.
 */
export function visibleSpanEnds(
  out: SpanRange,
  sinceStart: number,
  spanDuration: number,
  slides: number,
  linger: number,
  maxCount: number,
): SpanRange {
  if (!(spanDuration > 0) || slides < 1 || maxCount < 1) {
    out.first = 0;
    out.last = -1;
    return out;
  }
  // The first span end appears before the slider starts, hence the lower limit of 0.
  const last = Math.min(slides - 1, Math.max(0, Math.floor(sinceStart / spanDuration) + 1));
  let first = Math.max(0, Math.ceil((sinceStart - linger) / spanDuration) - 1);
  if (last - first + 1 > maxCount) first = last - maxCount + 1;
  out.first = first;
  out.last = last;
  return out;
}

/** Ticks pop in over this many ms. */
const TICK_FADE_IN = 150;
/** A missed tick fades out over this many ms, easing out (`DrawableSliderTick.ANIM_DURATION`). */
const TICK_MISS_FADE_OUT = 150;

/**
 * When a slider tick starts to appear: ticks of the first span appear spread
 * out along the slider as it fades in, later ones shortly after the ball
 * turned around.
 */
export function sliderTickAppearTime(
  tickTime: number,
  spanStartTime: number,
  spanIndex: number,
  preempt: number,
): number {
  const offset = spanIndex > 0 ? 200 : preempt * 0.66;
  return tickTime - ((tickTime - spanStartTime) / 2 + offset);
}

export interface TickState {
  alpha: number;
  scale: number;
}

/**
 * State of a slider tick. A hit tick disappears at once. A missed one does too, as in stable
 * (its recordings show the tick's place empty, only the sound), or with `fadeMissed` (lazer's
 * look) fades out over 150 ms, quickly at first (`DrawableSliderTick.UpdateHitStateTransforms`).
 * Hidden fades the tick away before the ball reaches it.
 */
export function sliderTick(
  out: TickState,
  time: number,
  tickTime: number,
  appearTime: number,
  hidden: boolean,
  judgement: PointJudgement,
  fadeMissed: boolean,
): TickState {
  out.scale = 1;
  out.alpha = 0;
  if (time < appearTime) return out;
  const elapsed = time - appearTime;
  let alpha = progress(elapsed, 0, TICK_FADE_IN);
  out.scale = 0.5 + 0.5 * easeOutElasticHalf(elapsed / (TICK_FADE_IN * 4));
  if (hidden) {
    const fadeOut = Math.min(tickTime - appearTime - TICK_FADE_IN, 1000);
    alpha *= fadeOut > 0 ? clamp01((tickTime - time) / fadeOut) : 0;
  }
  if (time >= tickTime) {
    if (judgement === true) alpha = 0;
    else if (judgement === false && !fadeMissed) alpha = 0;
    else if (judgement === false) {
      alpha *= 1 - easeOutQuint(progress(time, tickTime, TICK_MISS_FADE_OUT));
    }
  }
  out.alpha = alpha;
  return out;
}
