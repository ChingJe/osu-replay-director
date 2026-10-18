/**
 * Alpha / scale timelines of everything drawn for hit objects. Pure functions
 * of time and play state: no display objects, no allocation. Functions that
 * produce several values write into an `out` object supplied by the caller.
 *
 * The timings follow osu!stable as reproduced by osu!lazer's legacy skin
 * components (`LegacyFollowCircle`, `FollowCircle`, judgements, hit circles)
 * (Copyright (c) ppy Pty Ltd, MIT Licence; see THIRD_PARTY_NOTICES.md).
 */

import { SliderEventState } from './types.ts';
import type { HitResult } from './types.ts';

/**
 * The judgement whose sprite shows for an object's result: none while it is
 * unjudged, and none for a 300 when 300s are hidden (the other results always
 * show).
 */
export function shownJudgement(result: HitResult | null, hideHit300: boolean): HitResult | null {
  return result === 300 && hideHit300 ? null : result;
}

export function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function easeOutQuad(t: number): number {
  return t * (2 - t);
}

function easeInQuad(t: number): number {
  return t * t;
}

/** Overshooting ease used for slider ticks popping in (osu-framework's `OutElasticHalf`). */
function easeOutElasticHalf(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return Math.pow(2, -10 * t) * Math.sin((0.5 * t - 0.075) * ((2 * Math.PI) / 0.3)) + 1;
}

/** Progress 0-1 of `time` through `[start, start + duration]`; a zero duration is a step. */
function progress(time: number, start: number, duration: number): number {
  if (duration <= 0) return time >= start ? 1 : 0;
  return clamp01((time - start) / duration);
}

// ---- Appearing ---------------------------------------------------------

/** Hidden: fraction of the preempt spent fading in, then fading out. */
const HIDDEN_FADE_IN = 0.4;
const HIDDEN_FADE_OUT = 0.3;

/**
 * Alpha of an object that starts to appear at `appearTime` and is due
 * `preempt` ms later, before any hit/miss animation.
 *
 * Normal: fades in over `fadeIn` and stays. Hidden: fades in over
 * `0.4 * preempt`, then out over `0.3 * preempt`.
 */
export function appearAlpha(
  time: number,
  appearTime: number,
  preempt: number,
  fadeIn: number,
  hidden: boolean,
): number {
  if (time < appearTime) return 0;
  if (!hidden) return progress(time, appearTime, fadeIn);
  const fadeInEnd = appearTime + preempt * HIDDEN_FADE_IN;
  if (time < fadeInEnd) return progress(time, appearTime, preempt * HIDDEN_FADE_IN);
  return 1 - progress(time, fadeInEnd, preempt * HIDDEN_FADE_OUT);
}

/** Approach circles start at this multiple of the circle size. */
const APPROACH_START_SCALE = 4;

/** Scale of the approach circle relative to the hit circle: 4 at `hitTime - preempt`, 1 at `hitTime`. */
export function approachCircleScale(time: number, hitTime: number, preempt: number): number {
  return 1 + (APPROACH_START_SCALE - 1) * clamp01((hitTime - time) / preempt);
}

/** Alpha of the approach circle of an unjudged object; it is gone once the hit time is reached. */
export function approachCircleAlpha(
  time: number,
  hitTime: number,
  preempt: number,
  fadeIn: number,
): number {
  if (time >= hitTime) return 0;
  return progress(time, hitTime - preempt, Math.min(fadeIn * 2, preempt));
}

// ---- Hit circles -------------------------------------------------------

/** Judgement state of a circle-like piece. */
export const PieceJudgement = { Pending: 0, Hit: 1, Missed: 2 } as const;
export type PieceJudgement = (typeof PieceJudgement)[keyof typeof PieceJudgement];

/** A hit circle grows to this scale and fades out over this many ms when hit. */
const HIT_SCALE = 1.4;
export const HIT_FADE_OUT = 240;
/** A missed circle fades out over this many ms without growing. */
const MISS_FADE_OUT = 100;
/** Skins of version 2.0 and later fade the number this fast on a hit, without scaling it. */
const NUMBER_FADE_OUT = HIT_FADE_OUT / 4;

export interface CirclePieceState {
  /** Alpha of circle and overlay. */
  alpha: number;
  /** Scale of circle and overlay, 1 = normal size. */
  scale: number;
  numberAlpha: number;
  numberScale: number;
}

export function createCirclePieceState(): CirclePieceState {
  return { alpha: 0, scale: 1, numberAlpha: 0, numberScale: 1 };
}

/**
 * State of a circle (or slider head / end circle) at `time`.
 *
 * @param judgement What happened to the piece, and `judgedAt` when. A
 *   judgement later than `time` is ignored.
 * @param modernNumber True for skin versions >= 2.0 (number fades fast, no scaling).
 */
export function circlePiece(
  out: CirclePieceState,
  time: number,
  appearTime: number,
  preempt: number,
  fadeIn: number,
  hidden: boolean,
  judgement: PieceJudgement,
  judgedAt: number,
  modernNumber: boolean,
): CirclePieceState {
  if (judgement === PieceJudgement.Pending || time < judgedAt) {
    const alpha = appearAlpha(time, appearTime, preempt, fadeIn, hidden);
    out.alpha = alpha;
    out.scale = 1;
    out.numberAlpha = alpha;
    out.numberScale = 1;
    return out;
  }

  const base = appearAlpha(judgedAt, appearTime, preempt, fadeIn, hidden);
  const elapsed = time - judgedAt;
  if (judgement === PieceJudgement.Missed) {
    const alpha = base * (1 - progress(elapsed, 0, MISS_FADE_OUT));
    out.alpha = alpha;
    out.scale = 1;
    out.numberAlpha = alpha;
    out.numberScale = 1;
    return out;
  }

  const p = progress(elapsed, 0, HIT_FADE_OUT);
  out.alpha = base * (1 - p);
  out.scale = 1 + (HIT_SCALE - 1) * easeOutQuad(p);
  if (modernNumber) {
    out.numberAlpha = base * (1 - progress(elapsed, 0, NUMBER_FADE_OUT));
    out.numberScale = 1;
  } else {
    out.numberAlpha = out.alpha;
    out.numberScale = out.scale;
  }
  return out;
}

// ---- Shake -------------------------------------------------------------

export const SHAKE_DURATION = 160;
export const SHAKE_AMOUNT = 8;

/** Horizontal offset in osu! pixels `elapsed` ms after a shake started: two quick swings. */
export function shakeOffset(elapsed: number): number {
  if (!(elapsed > 0) || elapsed >= SHAKE_DURATION) return 0;
  return SHAKE_AMOUNT * Math.sin((elapsed / SHAKE_DURATION) * 4 * Math.PI);
}

// ---- Sliders -----------------------------------------------------------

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
  judgement: PieceJudgement,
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

  if (judgement === PieceJudgement.Pending || time < dueTime) {
    out.circleAlpha = circleAt(time);
    out.circleScale = 1;
    out.arrowAlpha = arrowAt(time);
    out.arrowScale = pulse;
    return out;
  }

  const circleBase = circleAt(dueTime);
  const arrowBase = arrowAt(dueTime);
  const elapsed = time - dueTime;
  if (judgement === PieceJudgement.Missed) {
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
 * State of a slider tick. A hit tick disappears at once (stable), a missed
 * one fades out. Hidden fades the tick away before the ball reaches it.
 */
export function sliderTick(
  out: TickState,
  time: number,
  tickTime: number,
  appearTime: number,
  hidden: boolean,
  judgement: PieceJudgement,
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
    if (judgement === PieceJudgement.Hit) alpha = 0;
    else if (judgement === PieceJudgement.Missed)
      alpha *= 1 - progress(time, tickTime, MISS_FADE_OUT);
  }
  out.alpha = alpha;
  return out;
}

export interface FollowCircleState {
  alpha: number;
  /** Fraction of the texture's natural size (already 1 = full follow circle). */
  scale: number;
}

export interface FollowCircleEvents {
  /** Time of the latest collected tick or repeat at or before the frame time, or -Infinity. */
  lastTick: number;
  /** Time of the latest missed tick, repeat or tail at or before the frame time, or -Infinity. */
  lastBreak: number;
}

/**
 * Picks out of a slider's scoring points what the follow circle reacts to
 * (osu!lazer's `FollowCircle.updateStateTransforms`): a collected tick or
 * repeat pulses it; a missed tick, repeat or tail breaks it, at the time that
 * point was judged. For the tail that is its judgement time, up to 36 ms
 * before the slider ends, not the end itself. The head does neither.
 *
 * @param events `Slider.events` (sorted by time).
 * @param states One `SliderEventState` per event; null is all pending.
 */
export function followCircleEvents(
  out: FollowCircleEvents,
  events: readonly { readonly kind: string; readonly time: number }[],
  states: ArrayLike<number> | null,
  time: number,
): FollowCircleEvents {
  out.lastTick = Number.NEGATIVE_INFINITY;
  out.lastBreak = Number.NEGATIVE_INFINITY;
  if (states === null) return out;
  for (let i = 0; i < events.length; i++) {
    const event = events[i]!;
    if (event.time > time) break;
    if (event.kind === 'head') continue;
    if (states[i] === SliderEventState.Missed) out.lastBreak = event.time;
    else if (states[i] === SliderEventState.Hit && event.kind !== 'tail') out.lastTick = event.time;
  }
  return out;
}

/**
 * State of the follow circle, after osu!lazer's `LegacyFollowCircle`.
 *
 * - Tracking starts: grows from half to full size in 180 ms and fades in in 60 ms.
 * - A tick or repeat is collected: brief 10 % pulse.
 * - Tracking is lost (key released, cursor left): nothing happens to the
 *   circle; it stays as it is.
 * - A tick, a repeat or the tail is missed after that (the slider breaks):
 *   doubles in size and fades in 100 ms, from the time that point was judged.
 *   A release with nothing left but the tail therefore keeps the circle until
 *   the tail's judgement time (up to 36 ms before the end) and bursts there.
 * - The tail is hit: shrinks slightly and fades in 200 ms from the slider's
 *   end. The engine reports the end of a tracked slider as tracking lost at
 *   its end time, which is this case, not a break; so is a release between
 *   the tail's judgement and the end.
 *
 * @param changedAt When `tracking` last changed; null if never.
 * @param lastTickTime `FollowCircleEvents.lastTick`.
 * @param lastBreakTime `FollowCircleEvents.lastBreak`.
 */
export function followCircle(
  out: FollowCircleState,
  time: number,
  sliderTime: number,
  sliderEndTime: number,
  tracking: boolean,
  changedAt: number | null,
  lastTickTime: number,
  lastBreakTime: number,
): FollowCircleState {
  out.alpha = 0;
  out.scale = 1;
  if (changedAt === null || time < changedAt) return out;

  if (!tracking) {
    // Released before the slider began: there was nothing to show.
    if (changedAt < sliderTime) return out;
    if (lastBreakTime >= changedAt && lastBreakTime < sliderEndTime) {
      const p = progress(time, lastBreakTime, 100);
      out.alpha = 1 - p;
      out.scale = 1 + p;
      return out;
    }
    if (time > sliderEndTime) followCircleEnd(out, time, sliderEndTime);
    else out.alpha = 1;
    return out;
  }

  const start = Math.max(changedAt, sliderTime);
  if (time < start) return out;
  if (time > sliderEndTime) return followCircleEnd(out, time, sliderEndTime);
  const remaining = Math.max(0, sliderEndTime - start);
  out.alpha = progress(time, start, Math.min(60, remaining));
  out.scale = 0.5 + 0.5 * easeOutQuad(progress(time, start, Math.min(180, remaining)));
  const sinceTick = time - lastTickTime;
  if (sinceTick >= 0 && sinceTick < 200 && out.scale >= 1) {
    out.scale *= 1.1 - 0.1 * (sinceTick / 200);
  }
  return out;
}

function followCircleEnd(
  out: FollowCircleState,
  time: number,
  sliderEndTime: number,
): FollowCircleState {
  const p = progress(time, sliderEndTime, 200);
  out.alpha = 1 - easeInQuad(p);
  out.scale = 1 - 0.2 * easeOutQuad(p);
  return out;
}

// ---- Judgement sprites -------------------------------------------------

const JUDGEMENT_FADE_IN = 120;
const JUDGEMENT_FADE_OUT_DELAY = 500;
const JUDGEMENT_FADE_OUT = 600;
/** Total time a judgement sprite is on screen. */
export const JUDGEMENT_DURATION = JUDGEMENT_FADE_OUT_DELAY + JUDGEMENT_FADE_OUT;
/** Largest tilt of a miss sprite, in radians (8.6 degrees). */
export const MISS_MAX_ROTATION = (8.6 * Math.PI) / 180;

export interface JudgementState {
  alpha: number;
  scale: number;
  /** Radians. */
  rotation: number;
  /** Vertical offset in skin pixels of the sprite, before the object scale. */
  offsetY: number;
}

export function createJudgementState(): JudgementState {
  return { alpha: 0, scale: 1, rotation: 0, offsetY: 0 };
}

/** Deterministic pseudo-random number in [-1, 1) from an integer seed. */
export function seededUnit(seed: number): number {
  let h = (seed | 0) + 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 0x80000000 - 1;
}

/**
 * Animation of a judgement sprite `elapsed` ms after the judgement.
 *
 * - All: fade in 120 ms, hold, fade out from 500 ms over 600 ms.
 * - Miss: shrinks from 1.6 to 1 in 100 ms, tilts by a random angle (derived
 *   from `seed`, so the same object always tilts the same way) and, for skin
 *   versions >= 2.0, drops down.
 * - Hits with a single-frame sprite: quick bounce 0.6 -> 1.1 -> 0.9 -> 1.
 *   Animated sprites do not scale.
 */
export function judgement(
  out: JudgementState,
  elapsed: number,
  miss: boolean,
  animated: boolean,
  modernSkin: boolean,
  seed: number,
): JudgementState {
  out.alpha = 0;
  out.scale = 1;
  out.rotation = 0;
  out.offsetY = 0;
  if (elapsed < 0 || elapsed >= JUDGEMENT_DURATION) return out;

  out.alpha =
    Math.min(1, elapsed / JUDGEMENT_FADE_IN) *
    (1 - progress(elapsed, JUDGEMENT_FADE_OUT_DELAY, JUDGEMENT_FADE_OUT));

  if (miss) {
    out.scale = 1.6 - 0.6 * easeInQuad(progress(elapsed, 0, 100));
    const rotation = MISS_MAX_ROTATION * seededUnit(seed);
    out.rotation =
      elapsed < JUDGEMENT_FADE_IN
        ? rotation * (elapsed / JUDGEMENT_FADE_IN)
        : rotation *
          (1 +
            easeInQuad(
              progress(elapsed, JUDGEMENT_FADE_IN, JUDGEMENT_DURATION - JUDGEMENT_FADE_IN),
            ));
    if (modernSkin) out.offsetY = -5 + 80 * easeInQuad(elapsed / JUDGEMENT_DURATION);
    return out;
  }

  if (!animated) {
    const t = elapsed / JUDGEMENT_FADE_IN;
    if (t < 0.8) out.scale = 0.6 + 0.5 * (t / 0.8);
    else if (t < 1) out.scale = 1.1;
    else if (t < 1.2) out.scale = 1.1 - 0.2 * ((t - 1) / 0.2);
    else if (t < 1.4) out.scale = 0.95 + 0.05 * ((t - 1.2) / 0.2);
  }
  return out;
}

// ---- Follow points -----------------------------------------------------

/** Distance between follow points in osu! pixels. */
const FOLLOW_POINT_SPACING = 32;
/** How long before its fade-out a follow point starts to appear (at AR <= 10.33). */
const FOLLOW_POINT_PREEMPT = 800;

/** Number of follow points between two objects `distance` osu! pixels apart. */
export function followPointCount(distance: number): number {
  const first = FOLLOW_POINT_SPACING * 1.5;
  const limit = distance - FOLLOW_POINT_SPACING;
  if (!(limit > first)) return 0;
  return Math.ceil((limit - first) / FOLLOW_POINT_SPACING);
}

/** Position of follow point `k` as a fraction of the way from the first object to the second. */
export function followPointFraction(k: number, distance: number): number {
  return (FOLLOW_POINT_SPACING * 1.5 + FOLLOW_POINT_SPACING * k) / distance;
}

/** Time a follow point starts fading out: it leads the way from one object to the next. */
export function followPointFadeOutTime(
  fraction: number,
  previousEndTime: number,
  nextStartTime: number,
): number {
  return previousEndTime + fraction * (nextStartTime - previousEndTime);
}

/** Preempt of follow points, shortened like the approach time on very high AR. */
export function followPointPreempt(objectPreempt: number): number {
  return FOLLOW_POINT_PREEMPT * Math.min(1, objectPreempt / 450);
}

export interface FollowPointState {
  alpha: number;
  scale: number;
  /**
   * Fraction of the full distance the point is still behind its final
   * position (0.1 when it appears, 0 once settled).
   */
  lag: number;
}

/**
 * State of a follow point.
 *
 * @param fadeDuration The fade-in of the object the points lead to.
 * @param animate Whether the point slides and shrinks into place; stable does
 *   this for single-frame follow points only.
 */
export function followPoint(
  out: FollowPointState,
  time: number,
  fadeInTime: number,
  fadeOutTime: number,
  fadeDuration: number,
  animate: boolean,
): FollowPointState {
  out.scale = 1;
  out.lag = 0;
  if (time < fadeInTime) {
    out.alpha = 0;
    return out;
  }
  const appear = progress(time, fadeInTime, fadeDuration);
  out.alpha = Math.min(appear, 1 - progress(time, fadeOutTime, fadeDuration));
  if (animate) {
    const eased = easeOutQuad(appear);
    out.scale = 1.5 - 0.5 * eased;
    out.lag = 0.1 * (1 - eased);
  }
  return out;
}

// ---- Spinner -----------------------------------------------------------

/** Spinners fade in during the last 200 ms before they start and fade out after they end. */
const SPINNER_FADE_IN = 200;
const SPINNER_FADE_OUT = 240;

export function spinnerAlpha(time: number, startTime: number, endTime: number): number {
  if (time <= endTime) return progress(time, startTime - SPINNER_FADE_IN, SPINNER_FADE_IN);
  return 1 - progress(time, endTime, SPINNER_FADE_OUT);
}

/** Scale of the spinner approach circle in multiples of its sprite scale: 1.86 shrinking to 0.1. */
export function spinnerApproachScale(time: number, startTime: number, endTime: number): number {
  return 1.86 - (1.86 - 0.1) * progress(time, startTime, endTime - startTime);
}

/** Alpha of the "spin!" prompt: gone by the end of the spinner. */
export function spinnerSpinAlpha(time: number, startTime: number, endTime: number): number {
  const fade = Math.min(400, endTime - startTime);
  return 1 - progress(time, endTime - fade, fade);
}

export interface SpinnerClearState {
  alpha: number;
  scale: number;
}

/** The "clear" text: pops in at double size when the spinner is cleared. */
export function spinnerClear(
  out: SpinnerClearState,
  time: number,
  clearedAt: number | null,
): SpinnerClearState {
  out.alpha = 0;
  out.scale = 1;
  if (clearedAt === null || time < clearedAt) return out;
  const elapsed = time - clearedAt;
  out.alpha = progress(elapsed, 0, 120);
  if (elapsed < 240) out.scale = 2 - 1.2 * easeOutQuad(elapsed / 240);
  else out.scale = 0.8 + 0.2 * progress(elapsed, 240, 160);
  return out;
}
