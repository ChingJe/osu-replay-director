/**
 * The values of a job's file name tokens, for the export dialog's preview: what the export
 * queue fills the template with when the job starts (the play's player, beatmap, mods,
 * accuracy, pp and date), read from the library's lists.
 */

import { accuracy } from '@ord/core';
import type { BeatmapSetInfo, ExportJob, FileNameValues, ReplayInfo } from '@ord/core';
import { formatAccuracy } from '../shell/library-parts.ts';
import { formatReplayDate, shownMods } from '../shell/replay-model.ts';

/** The token values of `job`; null when its beatmap or replay is not among those listed. */
export function fileNameValues(
  job: ExportJob,
  sets: readonly BeatmapSetInfo[],
  replays: readonly ReplayInfo[],
  now: number,
): FileNameValues | null {
  const { source } = job;
  const set = sets.find(
    (candidate) =>
      candidate.id === source.beatmap.setId || candidate.alsoIn?.includes(source.beatmap.setId),
  );
  const difficulty = set?.difficulties.find((candidate) => candidate.md5 === source.beatmap.md5);
  if (!difficulty) return null;
  const beatmap = { artist: difficulty.artist, title: difficulty.title, diff: difficulty.version };
  if (source.kind === 'auto') {
    const mods = shownMods(source.mods).join('');
    return { player: 'Auto', ...beatmap, mods, acc: '100.00', pp: '', date: formatReplayDate(now) };
  }
  const replay = replays.find(
    (candidate) => candidate.id === source.replayId || candidate.alsoIn?.includes(source.replayId),
  );
  if (!replay) return null;
  return {
    player: replay.playerName ?? 'Unknown player',
    ...beatmap,
    mods: shownMods(replay.mods).join(''),
    acc: formatAccuracy(
      replay.accuracy ??
        accuracy({
          count300: replay.counts.n300,
          count100: replay.counts.n100,
          count50: replay.counts.n50,
          countMiss: replay.counts.miss,
        }),
    ).replace('%', ''),
    pp: typeof replay.pp === 'number' ? String(Math.round(replay.pp)) : '',
    date: formatReplayDate(replay.timestamp),
  };
}
