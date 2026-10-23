/**
 * The Flashlight mod's view: where the light is, how large and how dim, at
 * any beatmap time of a playback whose events are known in advance. Pure,
 * so that the picture at a time does not depend on how the playback got
 * there (seeking, pausing, rendering a video frame by frame).
 *
 * The behaviour and the numbers follow osu!lazer's `ModFlashlight` and
 * `OsuModFlashlight`, which reproduce stable's (Copyright (c) ppy Pty Ltd
 * <contact@ppy.sh>, MIT Licence):
 *
 * - The light is a circle of radius 125 osu! pixels that fades out to 1.4
 *   times that (see `render/flashlight.ts`). From a combo of 100 it shrinks
 *   to 0.8125 of that, from 200 to 0.625. Outside gameplay it grows to 2.5
 *   times: in breaks of at least 650 ms, before the gameplay starts (2
 *   seconds or the first object's preempt, whichever is longer, before the
 *   first object) and once every object is judged (lazer's `BreakTracker`).
 *   It changes size at a fixed speed: the full radius in 1 / 1.875 seconds.
 * - It follows the cursor with a delay: every 1/60 s it moves the eased
 *   (quadratic out) share `16.7 / 120` of the way.
 * - While a slider that has started is followed, the lit area is dimmed
 *   by 80 %.
 */

import { PLAYFIELD_CENTRE } from '@ord/core';
import type { GameEvent, GameFrame, ProcessedBeatmap, Vec2 } from '@ord/core';
import type { FlashlightState } from '../render/types.ts';

/** Radius of the light at a combo below 100, in osu! pixels. */
export const FLASHLIGHT_RADIUS = 125;
/** How much the lit area darkens while a slider is followed. */
const FLASHLIGHT_SLIDER_DIM = 0.8;
/** The size during breaks, relative to `FLASHLIGHT_RADIUS`. */
const BREAK_SCALE = 2.5;
/** Shorter breaks leave the light as it is (lazer's `BreakPeriod.HasEffect`). */
const MIN_BREAK_DURATION = 650;
/** The gameplay starts at least this long before the first object. */
const MIN_GAMEPLAY_LEAD = 2000;
/** Radius change per beatmap millisecond, relative to `FLASHLIGHT_RADIUS`. */
const RESIZE_SPEED = 1.875 / 1000;
/** Milliseconds the light takes to reach the cursor. */
const FOLLOW_DELAY = 120;
/** The light moves towards the cursor in steps of this many milliseconds. */
const FOLLOW_STEP = 1000 / 60;
/**
 * The light is followed from this long before the time asked for: any
 * earlier position has faded out of it (the share left after 600 ms is
 * below 1e-4).
 */
const FOLLOW_HISTORY = 600;

/** The size of the light at a combo, relative to `FLASHLIGHT_RADIUS`. */
export function comboScale(combo: number): number {
  if (combo >= 200) return 0.625;
  if (combo >= 100) return 0.8125;
  return 1;
}

/** A moment from which on the light aims at another size. */
interface SizeTarget {
  readonly time: number;
  readonly radius: number;
}

/** What a playback's light depends on, prepared once. */
export interface FlashlightTimeline {
  /** The cursor's samples: their times, and where it is from each on. */
  readonly cursorTimes: readonly number[];
  readonly cursorPositions: readonly Readonly<Vec2>[];
  /** Whether the cursor moves linearly between its samples rather than jumping at each. */
  readonly interpolated: boolean;
  /** From each time on the light aims at its radius; in time order, the first at -Infinity. */
  readonly sizes: readonly SizeTarget[];
  /** Times at which the number of sliders followed changes, and that number from then on. */
  readonly trackingTimes: readonly number[];
  readonly trackingCounts: readonly number[];
}

/**
 * The light's timeline of a playback: the cursor from `frames`, the combo,
 * slider tracking and completion from `events` (all the playback's events,
 * in order), and the breaks of `beatmap`. With `interpolated`, the cursor
 * moves linearly between the frames, as it does when the game updates
 * between them (lazer's replays; see `FrameUpdates`).
 */
export function flashlightTimeline(
  beatmap: ProcessedBeatmap,
  frames: readonly GameFrame[],
  events: readonly GameEvent[],
  options: { readonly interpolated?: boolean } = {},
): FlashlightTimeline {
  const cursorTimes: number[] = [];
  const cursorPositions: Vec2[] = [];
  for (const frame of frames) {
    // A frame without a cursor sample leaves the cursor where it was: as a
    // sample there, it also keeps an interpolated cursor still until the
    // frame, as the engine does (see `framesWithUpdates`).
    const position = frame.position ?? cursorPositions.at(-1);
    if (position === undefined) continue;
    if (cursorTimes.at(-1) === frame.time) cursorPositions[cursorPositions.length - 1] = position;
    else {
      cursorTimes.push(frame.time);
      cursorPositions.push(position);
    }
  }

  const combos: { time: number; combo: number }[] = [];
  // Each slider's followed stretches, from no earlier than its start.
  const changes: { time: number; delta: number }[] = [];
  const followedSince = new Map<number, number>();
  let completed = Number.POSITIVE_INFINITY;
  for (const event of events) {
    if (event.type === 'completed') {
      completed = event.time;
    } else if (event.type === 'judgement' || event.type === 'sliderPoint') {
      combos.push({ time: event.time, combo: event.combo });
    } else if (event.type === 'comboBreak') {
      combos.push({ time: event.time, combo: 0 });
    } else if (event.type === 'sliderTracking') {
      if (event.tracking) {
        const start = beatmap.hitObjects[event.objectIndex]?.time ?? event.time;
        followedSince.set(event.objectIndex, Math.max(event.time, start));
        continue;
      }
      const since = followedSince.get(event.objectIndex);
      followedSince.delete(event.objectIndex);
      if (since === undefined || since >= event.time) continue;
      changes.push({ time: since, delta: 1 }, { time: event.time, delta: -1 });
    }
  }
  changes.sort((a, b) => a.time - b.time || a.delta - b.delta);
  const trackingTimes: number[] = [];
  const trackingCounts: number[] = [];
  let followed = 0;
  for (const change of changes) {
    followed += change.delta;
    if (trackingTimes.at(-1) === change.time) trackingCounts[trackingCounts.length - 1] = followed;
    else {
      trackingTimes.push(change.time);
      trackingCounts.push(followed);
    }
  }
  return {
    cursorTimes,
    cursorPositions,
    interpolated: options.interpolated ?? false,
    sizes: sizeTargets(combos, breakPeriods(beatmap, completed)),
    trackingTimes,
    trackingCounts,
  };
}

interface Period {
  readonly startTime: number;
  readonly endTime: number;
}

/**
 * When the light takes its break size: the breaks that have an effect,
 * before the gameplay starts, and from `completed` (when every object is
 * judged) on.
 */
function breakPeriods(beatmap: ProcessedBeatmap, completed: number): Period[] {
  const periods: Period[] = beatmap.breaks.filter(
    (period) => period.endTime - period.startTime >= MIN_BREAK_DURATION,
  );
  const first = beatmap.hitObjects[0];
  if (first !== undefined) {
    const start = first.time - Math.max(MIN_GAMEPLAY_LEAD, beatmap.difficulty.preempt);
    periods.unshift({ startTime: Number.NEGATIVE_INFINITY, endTime: start });
  }
  if (completed < Number.POSITIVE_INFINITY) {
    periods.push({ startTime: completed, endTime: Number.POSITIVE_INFINITY });
  }
  return periods;
}

/** The radius the light aims at over time, from the combo and the breaks. */
function sizeTargets(
  combos: readonly { time: number; combo: number }[],
  breaks: readonly Period[],
): SizeTarget[] {
  const changes: { time: number; combo?: number; breaks?: number }[] = [
    ...combos.map(({ time, combo }) => ({ time, combo })),
    ...breaks.flatMap((period) => [
      { time: period.startTime, breaks: 1 },
      { time: period.endTime, breaks: -1 },
    ]),
  ];
  // Stable sort: at equal times combo changes come before breaks, in event order.
  changes.sort((a, b) => a.time - b.time);
  const targets: SizeTarget[] = [{ time: Number.NEGATIVE_INFINITY, radius: FLASHLIGHT_RADIUS }];
  let combo = 0;
  // How many of the (possibly overlapping) periods the time is in.
  let inBreaks = 0;
  for (const change of changes) {
    if (change.combo !== undefined) combo = change.combo;
    if (change.breaks !== undefined) inBreaks += change.breaks;
    const radius = FLASHLIGHT_RADIUS * (inBreaks > 0 ? BREAK_SCALE : comboScale(combo));
    const last = targets.at(-1)!;
    if (radius === last.radius) continue;
    if (change.time === last.time) targets[targets.length - 1] = { time: change.time, radius };
    else targets.push({ time: change.time, radius });
  }
  return targets;
}

/** Index of the last entry of `times` at or before `time`; -1 when there is none. */
function lastAtOrBefore(times: readonly number[], time: number): number {
  let low = 0;
  let high = times.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (times[middle]! <= time) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

function cursorAt(timeline: FlashlightTimeline, time: number): Readonly<Vec2> {
  const { cursorTimes, cursorPositions } = timeline;
  const index = lastAtOrBefore(cursorTimes, time);
  const at = cursorPositions[Math.max(0, index)] ?? PLAYFIELD_CENTRE;
  const next = cursorPositions[index + 1];
  if (!timeline.interpolated || index < 0 || next === undefined) return at;
  const t = (time - cursorTimes[index]!) / (cursorTimes[index + 1]! - cursorTimes[index]!);
  return { x: at.x + (next.x - at.x) * t, y: at.y + (next.y - at.y) * t };
}

/** Where the light is at `time`: following the cursor with its delay. */
function lightPosition(timeline: FlashlightTimeline, time: number): Vec2 {
  const share = Math.min(FOLLOW_STEP, FOLLOW_DELAY) / FOLLOW_DELAY;
  const eased = share * (2 - share);
  const start = time - FOLLOW_HISTORY;
  const position = { ...cursorAt(timeline, start) };
  for (let step = start + FOLLOW_STEP; step < time; step += FOLLOW_STEP) {
    const target = cursorAt(timeline, step);
    position.x += (target.x - position.x) * eased;
    position.y += (target.y - position.y) * eased;
  }
  const target = cursorAt(timeline, time);
  position.x += (target.x - position.x) * eased;
  position.y += (target.y - position.y) * eased;
  return position;
}

/** The light's radius at `time`: moving towards each target in turn at the resize speed. */
function lightRadius(timeline: FlashlightTimeline, time: number): number {
  const speed = FLASHLIGHT_RADIUS * RESIZE_SPEED;
  const { sizes } = timeline;
  let radius = sizes[0]!.radius;
  for (let i = 1; i < sizes.length && sizes[i]!.time <= time; i++) {
    const until = Math.min(time, sizes[i + 1]?.time ?? time);
    radius = approach(radius, sizes[i]!.radius, (until - sizes[i]!.time) * speed);
  }
  return radius;
}

function approach(value: number, target: number, maxChange: number): number {
  if (value < target) return Math.min(target, value + maxChange);
  return Math.max(target, value - maxChange);
}

/** The light at `time`. */
export function flashlightAt(timeline: FlashlightTimeline, time: number): FlashlightState {
  const { x, y } = lightPosition(timeline, time);
  const tracking = lastAtOrBefore(timeline.trackingTimes, time);
  const followed = tracking >= 0 && timeline.trackingCounts[tracking]! > 0;
  return {
    x,
    y,
    radius: lightRadius(timeline, time),
    dim: followed ? FLASHLIGHT_SLIDER_DIM : 0,
  };
}
