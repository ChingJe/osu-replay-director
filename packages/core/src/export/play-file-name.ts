/**
 * The values of a play's file name tokens (`FileNameValues`), from the library's description of
 * its beatmap and replay. Shared by the export dialog's preview and the export queue, so that
 * the preview shows the name the queue writes.
 */

import type { DifficultyInfo, ReplayInfo } from '../api-library.ts';
import { modLabel } from '../mods.ts';
import type { AppliedMod } from '../mods.ts';
import { formatAccuracy, replayAccuracy } from '../grades.ts';
import { ppToken } from '../play-tokens.ts';
import { zonedDateToken } from '../text.ts';
import type { FileNameValues } from './file-name.ts';

/**
 * The mods as file names show them: acronyms run together, `NM` for none, a speed mod with a
 * rate of its own followed by it (`DT(1.3x)`, see `modLabel`). Classic (`CL`) is left out: it only
 * marks a stable replay.
 */
export function modsToken(mods: readonly AppliedMod[]): string {
  const labels = mods.filter((mod) => mod.acronym.toUpperCase() !== 'CL').map(modLabel);
  return labels.length > 0 ? labels.join('') : 'NM';
}

/** How many minutes this computer's zone is ahead of UTC at `timestamp` (its summer time too). */
export function localUtcOffset(timestamp: number): number {
  const offset = -new Date(timestamp).getTimezoneOffset();
  // Not -0 for UTC.
  return offset === 0 ? 0 : offset;
}

/**
 * The token values of a play of `difficulty`: `replay`'s, or Auto's with `mods`, which always
 * has 100% accuracy and no pp and is dated `now`. The date is written in the zone `utcOffset`
 * (the job's, as the thumbnail and the cards write it), in local time without one.
 */
export function playFileNameValues(
  difficulty: Pick<DifficultyInfo, 'artist' | 'title' | 'version'>,
  play:
    | { replay: ReplayInfo; utcOffset?: number | null }
    | { autoMods: readonly AppliedMod[]; now: number; utcOffset?: number | null },
): FileNameValues {
  const beatmap = { artist: difficulty.artist, title: difficulty.title, diff: difficulty.version };
  if (!('replay' in play)) {
    const mods = modsToken(play.autoMods);
    return {
      player: 'Auto',
      ...beatmap,
      mods,
      acc: '100.00',
      pp: ppToken(null),
      date: zonedDateToken(play.now, play.utcOffset ?? null),
      range: '',
    };
  }
  const { replay } = play;
  return {
    player: replay.playerName ?? 'Unknown player',
    ...beatmap,
    mods: modsToken(replay.mods),
    acc: formatAccuracy(replayAccuracy(replay), replay.client),
    pp: ppToken(replay.pp),
    date: zonedDateToken(replay.timestamp, play.utcOffset ?? null),
    range: '',
  };
}
