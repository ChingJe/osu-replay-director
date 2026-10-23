/** How a replay is described on the library screen. Pure. */

import { clockRate } from '@ord/core';
import type { AppliedMod, ReplayInfo } from '@ord/core';

/**
 * The acronyms to show for a play's mods: Classic (`CL`), which only marks
 * a stable replay, left out; `NM` when nothing else is left.
 */
export function shownMods(mods: readonly AppliedMod[]): string[] {
  const acronyms = mods.map((mod) => mod.acronym).filter((acronym) => acronym !== 'CL');
  return acronyms.length > 0 ? acronyms : ['NM'];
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
  const date = new Date(timestamp);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The name to show for a replay's player. */
export function playerLabel(replay: Pick<ReplayInfo, 'playerName'>): string {
  return replay.playerName?.trim() || 'Unknown player';
}
