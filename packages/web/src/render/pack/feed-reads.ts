/** Whether an element draws anything of the widgets' sources, which load after the play. */

import type { OptionValues } from '@ord/core';
import { liveTemplates } from './pack-params.ts';
import { programOf } from './pack-renderer.ts';
import type { PackSource } from './pack-resources.ts';

/** The values the play and its beatmap give alone, in an element that reads the replay. */
export const PLAY_VALUES: ReadonlySet<string> = new Set([
  ...['time', 'beatmapTime', 'rate', 'client', 'failed', 'failed.time', 'inBreak', 'kiai'],
  ...['hp', 'score'],
  ...['beat.index', 'beat.phase', 'beat.length', 'beat.inMeasure', 'beat.bpm'],
  ...['combo', 'combo.max', 'accuracy', 'accuracy.text', 'skip.visible'],
  ...['hitError.unstableRate', 'hitError.average', 'hitError.marks', 'hitError.bins'],
  ...['hitWindow.great', 'hitWindow.ok', 'hitWindow.meh'],
  ...['count.great', 'count.ok', 'count.meh', 'count.miss', 'count.sliderBreak'],
  ...['k1.pressed', 'k1.count', 'k1.bpm', 'k1.label', 'keys.presses'],
  ...['k2.pressed', 'k2.count', 'k2.bpm', 'k2.label', 'keys.used', 'keys.usedPresses'],
  ...['k1.sinceDown', 'k2.sinceDown', 'k1.sinceUp', 'k2.sinceUp', 'cursor.x', 'cursor.y'],
  ...['beatmap.maxCombo', 'beatmap.length', 'beatmap.background'],
  ...['beatmap.cs', 'beatmap.ar', 'beatmap.od', 'beatmap.hp'],
  ...['countdown.active', 'countdown.seconds', 'countdown.progress', 'countdown.opacity'],
]);

export function readsFeed(
  pack: Readonly<PackSource>,
  options: OptionValues,
  /** Whether it reads the replay, not the play's result. */
  replay: boolean,
): boolean {
  if (liveTemplates(pack.manifest, options).length > 0) return true;
  const { values } = programOf(pack);
  // The result takes even the clock rate from the sources.
  return values.some((name) => !replay || !PLAY_VALUES.has(name));
}
