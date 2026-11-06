/**
 * Where the countdown shows in one attempt of a beatmap: through the intro and through the
 * breaks. Pure; drawing and fading are the player's. Everything the player sees is in real time:
 * with DoubleTime a stretch of beatmap time lasts 1 / 1.5 as long.
 */

import type { ProcessedBeatmap } from '../objects/types.ts';

/** An intro is only counted down when it is longer than this, in real ms. */
export const INTRO_COUNTDOWN_MIN = 3000;
/** A break shorter than this, in real ms, shows no countdown (too short to read). */
export const BREAK_COUNTDOWN_MIN = 1000;
/** A stretch of beatmap time with a countdown to its end. */
export interface CountdownSection {
  readonly kind: 'intro' | 'break';
  readonly start: number;
  readonly end: number;
}

/**
 * The stretches of one attempt that get a countdown, in time order:
 *
 * - the intro, from the attempt's start time to the moment the first object
 *   starts to appear (its time minus the preempt), when that takes more than
 *   {@link INTRO_COUNTDOWN_MIN} of real time;
 * - every break of the beatmap, start to end, that lasts at least
 *   {@link BREAK_COUNTDOWN_MIN} of real time. Breaks come straight from the
 *   file and need not make sense: one that starts before the first object
 *   (it would run into the intro and outlive a skip), ends after the last
 *   object has ended, or ends no later than it starts is left out.
 *
 * @param startTime Beatmap time the attempt starts at.
 * @param rate Beatmap ms per real ms (1.5 with DoubleTime).
 */
export function countdownSections(
  beatmap: ProcessedBeatmap,
  startTime: number,
  rate: number,
): CountdownSection[] {
  const sections: CountdownSection[] = [];
  const first = beatmap.hitObjects[0];
  if (first) {
    const end = first.time - beatmap.difficulty.preempt;
    if ((end - startTime) / rate > INTRO_COUNTDOWN_MIN) {
      sections.push({ kind: 'intro', start: startTime, end });
    }
  }
  const last = beatmap.hitObjects.reduce((end, object) => Math.max(end, object.endTime), -Infinity);
  for (const period of beatmap.breaks) {
    if (!first || period.startTime < first.time || period.endTime > last) continue;
    if (period.endTime <= period.startTime) continue;
    if ((period.endTime - period.startTime) / rate >= BREAK_COUNTDOWN_MIN) {
      sections.push({ kind: 'break', start: period.startTime, end: period.endTime });
    }
  }
  return sections.sort((a, b) => a.start - b.start);
}
