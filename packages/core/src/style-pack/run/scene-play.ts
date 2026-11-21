/**
 * What a scene's pack knows of the scene's past: the two events that happen in it. `scene.enter`
 * happens at the pack's time 0 and `scene.exit` at the time the clock gives (`sceneClock`), so
 * the animations they start run from there. The scene's time is the pack's own, at the rate of
 * 1, whatever the clip's speed-up is.
 */

import { PackPlayData } from './play-data.ts';
import type { PackEvent } from './play-data.ts';

const NO_DATA: PackEvent['data'] = Object.freeze({});

/** The record of the events of a scene whose exit is at the pack's time `exitAt` (ms). */
export function scenePlayData(exitAt: number): PackPlayData {
  const events = new Map<string, readonly PackEvent[]>([
    ['scene.enter', [{ time: 0, data: NO_DATA }]],
    ['scene.exit', [{ time: exitAt, data: NO_DATA }]],
  ]);
  return new PackPlayData(1, events, new Map(), null);
}
