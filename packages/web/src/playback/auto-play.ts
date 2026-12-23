/**
 * How Auto plays with its mods: the rules it is judged by, and how the player names its mods
 * and speed. Pure.
 */

import { acronymsInWrittenOrder, clockRate, createRules, hasMod } from '@ord/core';
import type { AppliedMod, RuleSet } from '@ord/core';

/**
 * The rules Auto plays by: stable's, with its mods. Stable has no custom speeds; a speed mod's
 * `speed_change` sets the clock rate as in osu!lazer, and the music's pitch follows the mod (DT
 * and HT keep it, NC raises it).
 */
export function autoRules(mods: readonly AppliedMod[]): RuleSet {
  return createRules({ client: 'stable', mods });
}

/** Whether the mods change the speed of the play (DT, NC or HT). */
function hasSpeedMod(mods: readonly AppliedMod[]): boolean {
  return ['DT', 'NC', 'HT'].some((acronym) => hasMod(mods, acronym));
}

/**
 * Auto's mods as the player shows them: `+HDDT 1.50×` (the speed with a speed mod only, to two
 * decimals), or `No mods`.
 */
export function autoModsText(mods: readonly AppliedMod[]): string {
  if (mods.length === 0) return 'No mods';
  const acronyms = `+${acronymsInWrittenOrder(mods.map((mod) => mod.acronym)).join('')}`;
  return hasSpeedMod(mods) ? `${acronyms} ${clockRate(mods).toFixed(2)}×` : acronyms;
}
