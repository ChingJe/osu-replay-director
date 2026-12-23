/**
 * What a scene's pack knows of the scene's past: the two events that happen in it. `scene.enter`
 * happens at the pack's time 0 and `scene.exit` at the time the clock gives (`sceneClock`), so
 * the animations they start run from there. The way in runs in the pack's own time, faster in a
 * short clip; the way out runs in the clip's, so that it ends with the card's fade.
 */

import { PackPlayData } from './play-data.ts';
import type { PackEvent } from './play-data.ts';
import type { SceneClock } from '../scene-timing.ts';

const NO_DATA: PackEvent['data'] = Object.freeze({});

export function scenePlayData({ exitAt, rate }: Pick<SceneClock, 'exitAt' | 'rate'>): PackPlayData {
  const events = new Map<string, readonly PackEvent[]>([
    ['scene.enter', [{ time: 0, data: NO_DATA }]],
    ['scene.exit', [{ time: exitAt, data: NO_DATA, rate }]],
  ]);
  return new PackPlayData(1, events, new Map(), null);
}
