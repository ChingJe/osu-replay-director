/** The key presses of a frame as the items of `keys.presses` and `keys.usedPresses`. */

import { STYLE_PACK_LIMITS } from '@ord/core';
import type { Item, KeyRecord, Value } from '@ord/core';
import type { HudState } from '../types.ts';

/** How far back the key presses of `keys.presses` reach, real ms. Their `start` and `end` are real ms of the play too, like `time`. */
const PRESS_WINDOW_MS = 10_000;

type KeyHistory = HudState['keyHistory'];
type Presses = KeyRecord['used'][number]['presses'];

/**
 * The recent presses of the two keys, oldest first. `start` and `end` are real ms of the play;
 * `beatmapStart` and `beatmapEnd` are the same instants in beatmap ms (a press still held ends
 * at the frame's time). At most the newest `STYLE_PACK_LIMITS.keyPresses` presses are listed. A
 * `repeat` draws the first items of a list up to its maximum, so a pack that wants the newest
 * ones cuts the list with `slice(keys.presses, -n)`.
 */
export function pressItems(history: KeyHistory, time: number, rate: number): Value {
  return history == null ? null : recentPresses(history.presses, 'key', time, rate);
}

/** As {@link pressItems}, of every key of `keys.used`: `lane` is the key's place in that list. */
export function usedPressItems(history: KeyHistory, time: number, rate: number): Value {
  if (history == null) return null;
  const lanes = history.used.map((key) => key.presses);
  return recentPresses(lanes, 'lane', time, rate);
}

/** The keys that have a lane, with whether each is down; without a record of the presses, the two keys. */
export function usedKeyItems({ keyHistory, keys }: HudState, time: number): Value {
  if (keyHistory == null)
    return keys.labels.map((label, index): Item => ({
      key: index + 1,
      label,
      pressed: keys.down[index]!,
    }));
  return keyHistory.used.map(({ key, label, presses }): Item => ({
    key,
    label,
    pressed: (presses.findLast((press) => press.down <= time)?.up ?? time) > time,
  }));
}

/** `place` names the field that holds which of `keys` a press is of, from 1. */
function recentPresses(
  keys: readonly Presses[],
  place: 'key' | 'lane',
  time: number,
  rate: number,
): Item[] {
  const from = time - PRESS_WINDOW_MS * rate;
  const items: Item[] = [];
  keys.forEach((presses, index) => {
    for (let at = presses.length - 1; at >= 0; at--) {
      const press = presses[at]!;
      if (press.down > time) continue;
      if (press.up < from) break;
      items.push({
        [place]: index + 1,
        start: press.down / rate,
        end: Math.min(press.up, time) / rate,
        beatmapStart: press.down,
        beatmapEnd: Math.min(press.up, time),
      });
    }
  });
  items.sort((a, b) => (a.start as number) - (b.start as number));
  return items.slice(-STYLE_PACK_LIMITS.keyPresses);
}
