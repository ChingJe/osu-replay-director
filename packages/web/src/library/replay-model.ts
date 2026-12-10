/** How a replay is described on the library screen. Pure. */

import { clockRate, localDateToken, modAcronyms } from '@ord/core';
import type { AppliedMod, ReplayInfo } from '@ord/core';

/**
 * The acronyms to show for a play's mods: Classic (`CL`), which only marks a stable replay, left
 * out; `NM` when nothing else is left; a speed mod is its plain acronym (the speed is written
 * beside the list), so that the acronym names the mod's style.
 */
export function shownMods(mods: readonly AppliedMod[]): string[] {
  return modAcronyms(mods, { rates: false });
}

/**
 * A play's mods as the player's top bar shows them: the acronyms of {@link shownMods} joined,
 * and with a speed mod the speed to two decimals, as Auto's mods show it: `HDDT 1.50×`,
 * `DT 1.35×` (lazer's custom speed), `NM`.
 */
export function modsWithSpeed(mods: readonly AppliedMod[]): string {
  const acronyms = shownMods(mods).join('');
  const rate = clockRate(mods);
  return rate === 1 ? acronyms : `${acronyms} ${rate.toFixed(2)}×`;
}

/** A play's date as `YYYY-MM-DD`, in local time. */
export function formatReplayDate(timestamp: number): string {
  return localDateToken(timestamp);
}

/** The name to show for a replay's player. */
export function playerLabel(replay: Pick<ReplayInfo, 'playerName'>): string {
  return replay.playerName?.trim() || 'Unknown player';
}
