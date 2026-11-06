/**
 * The countdown shown while nothing is to be hit: through the intro of a play
 * and through every break. Pure: `countdownAt` says what shows at a beatmap time within the
 * stretches `countdownSections` (in core) lists. Drawing is the
 * HUD's (`render/hud/countdown.ts`).
 *
 * Everything the player sees is in real time: with DoubleTime a stretch of
 * beatmap time lasts 1 / 1.5 as long, and so do the seconds counted.
 */

import type { CountdownSection } from '@ord/core';
import type { CountdownState } from '../render/types.ts';

/** Fade-in and fade-out of the countdown, in real ms. */
export const COUNTDOWN_FADE = 200;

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
