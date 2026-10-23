/**
 * The values of a play's file name tokens (`FileNameValues`), from the library's description of
 * its beatmap and replay. Shared by the export dialog's preview and the export queue, so that
 * the preview shows the name the queue writes.
 */

import type { DifficultyInfo, ReplayInfo } from '../api-library.ts';
import type { AppliedMod } from '../mods.ts';
import { accuracy } from '../rules/stable/scoring.ts';
import type { FileNameValues } from './file-name.ts';

/**
 * The mods as file names show them: acronyms run together, `NM` for none. Classic (`CL`) is
 * left out: it only marks a stable replay.
 */
function modsToken(mods: readonly AppliedMod[]): string {
  const acronyms = mods.map((mod) => mod.acronym).filter((acronym) => acronym !== 'CL');
  return acronyms.length > 0 ? acronyms.join('') : 'NM';
}

/** Accuracy (0–1) as two decimals rounded down, as the game shows it: `98.76`. */
function accuracyToken(value: number): string {
  return (Math.floor(value * 10_000 + 1e-9) / 100).toFixed(2);
}

/** `YYYY-MM-DD` in local time. */
function dateToken(timestamp: number): string {
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The replay's own accuracy (a lazer replay's), else stable's from its judgement counts. */
function replayAccuracy(replay: ReplayInfo): number {
  if (replay.accuracy !== undefined) return replay.accuracy;
  const { n300, n100, n50, miss } = replay.counts;
  return accuracy({ count300: n300, count100: n100, count50: n50, countMiss: miss });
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
    return { player: 'Auto', ...beatmap, mods, acc: '100.00', pp: '', date: dateToken(play.now) };
  }
  const { replay } = play;
  return {
    player: replay.playerName ?? 'Unknown player',
    ...beatmap,
    mods: modsToken(replay.mods),
    acc: accuracyToken(replayAccuracy(replay)),
    pp: typeof replay.pp === 'number' ? String(Math.round(replay.pp)) : '',
    date: dateToken(replay.timestamp),
  };
}
