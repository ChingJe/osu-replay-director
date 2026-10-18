/**
 * Stack heights: objects placed on the same spot shortly after one another
 * are fanned out so that each stays visible.
 *
 * Ported from osu!lazer's `OsuBeatmapProcessor` (Copyright (c) ppy Pty Ltd,
 * MIT Licence), which reproduces stable for both the current algorithm
 * (format v6 and later) and the old one.
 */

import type { Vec2 } from '../types.ts';

/** Objects closer than this (osu! pixels) count as being on the same spot. */
export const STACK_DISTANCE = 3;

/** The parts of a hit object the stacking algorithms read and write. */
export interface Stackable {
  kind: 'circle' | 'slider' | 'spinner';
  time: number;
  endTime: number;
  /** Unstacked start position. */
  position: Vec2;
  /** Unstacked position at `endTime` (for sliders: after all repeats). */
  endPosition: Vec2;
  /** Unstacked position of the far end of the path; used by the old algorithm only. */
  pathEndPosition: Vec2;
  stackHeight: number;
}

function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Sets `stackHeight` on every object.
 *
 * @param preempt Approach time in milliseconds.
 * @param stackLeniency `StackLeniency` of the beatmap.
 */
export function applyStacking(
  objects: Stackable[],
  formatVersion: number,
  preempt: number,
  stackLeniency: number,
): void {
  for (const object of objects) object.stackHeight = 0;
  if (objects.length === 0) return;

  // Stable computes the threshold in single precision from a truncated preempt.
  const stackThreshold = Math.fround(Math.trunc(preempt) * Math.fround(stackLeniency));

  if (formatVersion >= 6) applyStackingNew(objects, stackThreshold);
  else applyStackingOld(objects, stackThreshold);
}

function applyStackingNew(objects: Stackable[], stackThreshold: number): void {
  // Walk backwards so that the last object of a stack sits at height 0 and
  // earlier ones are raised above it.
  for (let i = objects.length - 1; i > 0; i--) {
    let n = i;
    let objectI = objects[i]!;
    // Objects that already received a height were handled as part of a stack
    // found from a later object.
    if (objectI.stackHeight !== 0 || objectI.kind === 'spinner') continue;

    if (objectI.kind === 'circle') {
      // A stack of circles, possibly sitting on the end of a slider.
      while (--n >= 0) {
        const objectN = objects[n]!;
        if (objectN.kind === 'spinner') continue;

        // Stable subtracts integer times here.
        if (Math.trunc(objectI.time) - Math.trunc(objectN.endTime) > stackThreshold) break;

        // Circles stacked on a slider's end are moved down-right (negative
        // heights) so that the slider stays where it was mapped.
        if (
          objectN.kind === 'slider' &&
          distance(objectN.endPosition, objectI.position) < STACK_DISTANCE
        ) {
          const offset = objectI.stackHeight - objectN.stackHeight + 1;
          for (let j = n + 1; j <= i; j++) {
            const objectJ = objects[j]!;
            if (distance(objectN.endPosition, objectJ.position) < STACK_DISTANCE) {
              objectJ.stackHeight -= offset;
            }
          }
          // The slider keeps height 0 and becomes the base of its own stack
          // when the outer loop reaches it.
          break;
        }

        if (distance(objectN.position, objectI.position) < STACK_DISTANCE) {
          objectN.stackHeight = objectI.stackHeight + 1;
          objectI = objectN;
        }
      }
    } else {
      // A slider: earlier objects ending on its head are always raised.
      while (--n >= 0) {
        const objectN = objects[n]!;
        if (objectN.kind === 'spinner') continue;

        if (objectI.time - objectN.time > stackThreshold) break;

        if (distance(objectN.endPosition, objectI.position) < STACK_DISTANCE) {
          objectN.stackHeight = objectI.stackHeight + 1;
          objectI = objectN;
        }
      }
    }
  }
}

/** Stacking of formats before v6: a forward pass that raises the earlier object. */
function applyStackingOld(objects: Stackable[], stackThreshold: number): void {
  for (let i = 0; i < objects.length; i++) {
    const current = objects[i]!;
    if (current.stackHeight !== 0 && current.kind !== 'slider') continue;

    let startTime = current.endTime;
    let sliderStack = 0;
    const position2 = current.kind === 'slider' ? current.pathEndPosition : current.position;

    for (let j = i + 1; j < objects.length; j++) {
      const next = objects[j]!;
      if (next.time - stackThreshold > startTime) break;

      if (distance(next.position, current.position) < STACK_DISTANCE) {
        current.stackHeight++;
        startTime = next.time;
      } else if (distance(next.position, position2) < STACK_DISTANCE) {
        // Objects on a slider's end go down-right instead of raising the slider.
        sliderStack++;
        next.stackHeight -= sliderStack;
        startTime = next.time;
      }
    }
  }
}
