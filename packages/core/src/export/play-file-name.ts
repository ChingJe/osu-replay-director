/**
 * The values of a play's file name tokens (`FileNameValues`), from the library's description of
 * its beatmap and replay. Shared by the export dialog's preview and the export queue, so that
 * the preview shows the name the queue writes.
 */

import type { DifficultyInfo, ReplayInfo } from '../api-library.ts';
import type { AppliedMod } from '../mods.ts';
import { formatAccuracyFloor, replayAccuracy } from '../grades.ts';
import type { FileNameValues } from './file-name.ts';

/**
 * The mods as file names show them: acronyms run together, `NM` for none. Classic (`CL`) is
 * left out: it only marks a stable replay.
 */
export function modsToken(mods: readonly AppliedMod[]): string {
  const acronyms = mods.map((mod) => mod.acronym).filter((acronym) => acronym !== 'CL');
  return acronyms.length > 0 ? acronyms.join('') : 'NM';
}

const pad = (value: number) => String(value).padStart(2, '0');

/** `YYYY-MM-DD` in local time. */
export function localDateToken(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * `YYYY-MM-DD` in the zone `utcOffset` minutes ahead of UTC, so that it is the same on every
 * computer; null: in local time ({@link localDateToken}).
 */
export function zonedDateToken(timestamp: number, utcOffset: number | null): string {
  if (utcOffset === null) return localDateToken(timestamp);
  const date = new Date(timestamp + utcOffset * 60_000);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** How many minutes this computer's zone is ahead of UTC at `timestamp` (its summer time too). */
export function localUtcOffset(timestamp: number): number {
  const offset = -new Date(timestamp).getTimezoneOffset();
  // Not -0 for UTC.
  return offset === 0 ? 0 : offset;
}

/**
 * The token values of a play of `difficulty`: `replay`'s, or Auto's with `mods`, which always
 * has 100% accuracy and no pp and is dated `now`.
 */
export function playFileNameValues(
  difficulty: Pick<DifficultyInfo, 'artist' | 'title' | 'version'>,
  play: { replay: ReplayInfo } | { autoMods: readonly AppliedMod[]; now: number },
): FileNameValues {
  const beatmap = { artist: difficulty.artist, title: difficulty.title, diff: difficulty.version };
  if (!('replay' in play)) {
    const mods = modsToken(play.autoMods);
    return {
      player: 'Auto',
      ...beatmap,
      mods,
      acc: '100.00',
      pp: '',
      date: localDateToken(play.now),
      range: '',
    };
  }
  const { replay } = play;
  return {
    player: replay.playerName ?? 'Unknown player',
    ...beatmap,
    mods: modsToken(replay.mods),
    acc: formatAccuracyFloor(replayAccuracy(replay)),
    pp: typeof replay.pp === 'number' ? String(Math.round(replay.pp)) : '',
    date: localDateToken(replay.timestamp),
    range: '',
  };
}
