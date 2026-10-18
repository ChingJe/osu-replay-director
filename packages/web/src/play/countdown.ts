/**
 * The countdown shown while nothing is to be hit: through the intro of a play
 * and through every break. Pure: `countdownSections` lists the stretches of
 * an attempt, `countdownAt` says what shows at a beatmap time. Drawing is the
 * HUD's (`render/hud/countdown.ts`).
 *
 * Everything the player sees is in real time: with DoubleTime a stretch of
 * beatmap time lasts 1 / 1.5 as long, and so do the seconds counted.
 */

import type { ProcessedBeatmap } from '@ord/core';
import type { CountdownState } from '../render/types.ts';

/** An intro is only counted down when it is longer than this, in real ms. */
export const INTRO_COUNTDOWN_MIN = 3000;
/** A break shorter than this, in real ms, shows no countdown (too short to read). */
export const BREAK_COUNTDOWN_MIN = 1000;
/** Fade-in and fade-out of the countdown, in real ms. */
export const COUNTDOWN_FADE = 200;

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

/**
 * What the countdown shows at a beatmap time; null outside every section.
 *
 * - `remainingSeconds`: real seconds left, rounded up (the last second shows 1);
 * - `progress`: remaining fraction of the section, 1 at its start, 0 at its end;
 * - `alpha`: 0..1, rising over the first {@link COUNTDOWN_FADE} of the section
 *   and falling over the last.
 *
 * A section is `start <= time < end`. Being a function of the time alone, the
 * countdown stands still while the clock is paused and is gone the moment the
 * time jumps past the end.
 */
export function countdownAt(
  sections: readonly CountdownSection[],
  time: number,
  rate: number,
): CountdownState | null {
  for (const section of sections) {
    if (time < section.start || time >= section.end) continue;
    const total = (section.end - section.start) / rate;
    const elapsed = (time - section.start) / rate;
    const remaining = total - elapsed;
    return {
      remainingSeconds: Math.max(1, Math.ceil(remaining / 1000)),
      progress: remaining / total,
      alpha: Math.min(1, elapsed / COUNTDOWN_FADE, remaining / COUNTDOWN_FADE),
    };
  }
  return null;
}
