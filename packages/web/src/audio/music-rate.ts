/**
 * How the speed mods change the music's pitch, as in osu!lazer (MIT,
 * https://github.com/ppy/osu, `osu.Game/Rulesets/Mods`), which matches
 * stable for the mods stable has:
 *
 * - Double Time and Half Time change the tempo and keep the pitch, unless
 *   lazer's "Adjust pitch" setting (`adjust_pitch`) is on; then the pitch
 *   follows the speed (`ModDoubleTime`, `ModHalfTime`, `RateAdjustModHelper`).
 * - Nightcore and Daycore raise or lower the pitch by their default speed,
 *   1.5 and 0.75, whatever speed they are set to; a speed other than the
 *   default changes the tempo on top (`ModNightcore`, `ModDaycore`).
 *
 * Hit sounds are not affected by any of them: lazer applies the speed mods
 * to the track only (its sample adjustments reach storyboard samples alone).
 */

import { DOUBLE_TIME_RATE, HALF_TIME_RATE, clockRate } from '@ord/core';
import type { AppliedMod } from '@ord/core';

/**
 * The factor the speed mods among `mods` apply to the music's frequencies
 * (1 = pitch kept). The music's rate is their clock rate (`clockRate`); the
 * viewer's own playback speed changes the tempo only, so watching slowed
 * down or sped up keeps this pitch.
 */
export function musicPitch(mods: readonly AppliedMod[]): number {
  // The first speed mod decides, as it decides the clock rate.
  for (const mod of mods) {
    switch (mod.acronym.toUpperCase()) {
      case 'DT':
      case 'HT':
        return mod.settings?.adjust_pitch === true ? clockRate([mod]) : 1;
      case 'NC':
        return DOUBLE_TIME_RATE;
      case 'DC':
        return HALF_TIME_RATE;
    }
  }
  return 1;
}
