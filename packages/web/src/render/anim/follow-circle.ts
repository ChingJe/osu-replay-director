/**
 * The slider's follow circle: what it reacts to, and its animation.
 *
 * Pure functions of time and play state: no display objects, no allocation.
 * Functions that produce several values write into an `out` object supplied
 * by the caller.
 *
 * The timings follow osu!stable as reproduced by osu!lazer's `LegacyFollowCircle` and `FollowCircle`
 * (Copyright (c) ppy Pty Ltd, MIT Licence; see THIRD_PARTY_NOTICES.md).
 */

import type { PointJudgement } from '../types.ts';
import { easeInQuad, easeOutQuad, progress } from './easing.ts';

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
 * @param points One judgement per event; null is all pending.
 */
export function followCircleEvents(
  out: FollowCircleEvents,
  events: readonly { readonly kind: string; readonly time: number }[],
  points: readonly PointJudgement[] | null,
  time: number,
): FollowCircleEvents {
  out.lastTick = Number.NEGATIVE_INFINITY;
  out.lastBreak = Number.NEGATIVE_INFINITY;
  if (points === null) return out;
  for (let i = 0; i < events.length; i++) {
    const event = events[i]!;
    if (event.time > time) break;
    if (event.kind === 'head') continue;
    if (points[i] === false) out.lastBreak = event.time;
    else if (points[i] === true && event.kind !== 'tail') out.lastTick = event.time;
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
