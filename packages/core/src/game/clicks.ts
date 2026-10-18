/**
 * What a click does to the circles and slider heads, under osu! stable's
 * notelock: only the earliest unjudged circle or slider head can be hit; a
 * click on a later, already visible one shakes it.
 */

import type { HitObject } from '../objects/types.ts';
import type { HitWindows } from '../rules/difficulty.ts';
import type { HitResult } from '../rules/scoring.ts';
import { EARLY_MISS_WINDOW, resultForTimingError } from '../rules/scoring.ts';
import type { ShakeEvent } from './types.ts';

/** What a click does to a circle or slider head. */
export type Click =
  | {
      readonly target: HitObject;
      /** The circle or slider head is judged: hit with `result`, or missed (`result` 0). */
      readonly action: 'hit' | 'miss';
      readonly result: HitResult;
    }
  | {
      readonly target: HitObject;
      /** The object shakes and stays unjudged. */
      readonly action: 'shake';
      readonly reason: ShakeEvent['reason'];
    };

/** What `resolveClick` needs to know about the game. */
export interface ClickContext {
  /** Circles and sliders in order: the objects a click can land on. */
  readonly targets: readonly HitObject[];
  readonly preempt: number;
  readonly hitWindows: HitWindows;
  /** Whether the cursor is on the circle or slider head. */
  readonly isUnderCursor: (object: HitObject) => boolean;
  /** Whether the circle or slider head is still unjudged. */
  readonly isPending: (object: HitObject) => boolean;
}

/**
 * What a click at `time` does, or null when it does nothing.
 *
 * `first` is the index into `targets` of the earliest unjudged one (or
 * `targets.length` when there is none).
 *
 * Precondition: `targets` is sorted by time, as `processBeatmap` guarantees.
 * Then the hit window deadlines judge targets in order and clicks only ever
 * judge the earliest unjudged one, so the judged targets always form a
 * prefix: every target before `first` is judged and every one after it is
 * unjudged. The notelock search relies on that and does not look back. It
 * still skips judged targets after `first`, a cheap guard so that a
 * hand-built, unsorted beatmap cannot make a click shake an object that has
 * already been judged.
 */
export function resolveClick(context: ClickContext, first: number, time: number): Click | null {
  const { targets, preempt, hitWindows, isUnderCursor, isPending } = context;
  const earliest = targets[first];
  if (!earliest) return null;

  if (isUnderCursor(earliest)) {
    const error = time - earliest.time;
    const result = resultForTimingError(error, hitWindows);
    if (result !== null) return { target: earliest, action: 'hit', result };
    if (error > -EARLY_MISS_WINDOW) {
      // Too early for the 50 window. (Too late cannot happen: the deadline
      // has already judged the object by then.)
      return { target: earliest, action: 'miss', result: 0 };
    }
    if (time >= earliest.time - preempt) {
      return { target: earliest, action: 'shake', reason: 'early' };
    }
    return null;
  }

  // Notelock: a click on a later, already visible object only shakes it. An
  // object is visible from `preempt` before its time on.
  for (let i = first + 1; i < targets.length; i++) {
    const object = targets[i]!;
    if (object.time - preempt > time) break;
    if (isPending(object) && isUnderCursor(object)) {
      return { target: object, action: 'shake', reason: 'notelock' };
    }
  }
  return null;
}
