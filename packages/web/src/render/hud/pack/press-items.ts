/** The key presses of a frame as the items of `keys.presses`. */

import { STYLE_PACK_LIMITS } from '@ord/core';
import type { Item, Value } from '@ord/core';
import type { HudState } from '../../types.ts';

/** How far back the key presses of `keys.presses` reach, real ms. Their `start` and `end` are real ms of the play too, like `time`. */
const PRESS_WINDOW_MS = 10_000;

/**
 * The recent presses of the two keys, oldest first. `start` and `end` are real ms of the play;
 * `beatmapStart` and `beatmapEnd` are the same instants in beatmap ms (a press still held ends
 * at the frame's time). At most the newest `STYLE_PACK_LIMITS.keyPresses` presses are listed. A
 * `repeat` draws the first items of a list up to its maximum, so a pack that wants the newest
 * ones cuts the list with `slice(keys.presses, -n)`.
 */
export function pressItems(history: HudState['keyHistory'], time: number, rate: number): Value {
  if (history == null) return null;
  const from = time - PRESS_WINDOW_MS * rate;
  const items: Item[] = [];
  history.presses.forEach((presses, index) => {
    for (let at = presses.length - 1; at >= 0; at--) {
      const press = presses[at]!;
      if (press.down > time) continue;
      if (press.up < from) break;
      items.push({
        key: index + 1,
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
