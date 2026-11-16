/**
 * Which circle or slider head a click lands on, as stable and lazer both
 * decide it: input reaches objects in beatmap order (the earlier one is on
 * top), from when they appear, and an object takes it only where the cursor
 * is on it.
 */

import { distanceSquared } from '../math.ts';
import type { HitObject } from '../objects/types.ts';
import type { ClickContext } from './types.ts';

/**
 * Two objects closer in time than this are not locked behind each other
 * by the classic notelock: an unfinished object only locks a later one that
 * starts more than this after the earlier one ends (a slider or spinner
 * still going on allows objects placed during it, "2B" beatmaps). Lazer's
 * `LegacyHitPolicy` calls it leniency for slightly unsnapped objects.
 */
export const NOTELOCK_LENIENCY = 3;

/** The cursor is on the circle or slider head: within its radius, the boundary included. */
export function isUnderCursor(context: ClickContext, object: HitObject): boolean {
  return distanceSquared(context.cursor, object.stackedPosition) <= context.radius * context.radius;
}

/**
 * Index into `context.objects` of the object a click lands on: the first,
 * from index `from` on, that is visible (from `preempt` before its time),
 * that `takes` and that is under the cursor. -1 when there is none.
 * Precondition: the objects are sorted by time, as `processBeatmap`
 * guarantees.
 */
export function clickTarget(
  context: ClickContext,
  from: number,
  takes: (object: HitObject) => boolean,
): number {
  const { clickedAt, objects, preempt } = context;
  for (let i = from; i < objects.length; i++) {
    const object = objects[i]!;
    if (object.time - preempt > clickedAt) break;
    if (takes(object) && isUnderCursor(context, object)) return i;
  }
  return -1;
}
