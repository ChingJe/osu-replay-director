/**
 * The values of a job's file name tokens, for the export dialog's preview: what the export
 * queue fills the template with when the job starts (the play's player, beatmap, mods,
 * accuracy, pp and date), read from the library's lists.
 */

import { playFileNameValues } from '@ord/core';
import type { BeatmapSetInfo, ExportJob, FileNameValues, ReplayInfo } from '@ord/core';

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
  if (source.kind === 'auto') return playFileNameValues(difficulty, { autoMods: source.mods, now });
  const replay = replays.find(
    (candidate) => candidate.id === source.replayId || candidate.alsoIn?.includes(source.replayId),
  );
  return replay ? playFileNameValues(difficulty, { replay }) : null;
}
