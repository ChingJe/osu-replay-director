/**
 * The values of a job's file name tokens, for the export dialog's preview: what the export
 * queue fills the template with when the job starts (the play's player, beatmap, mods,
 * accuracy, pp and date), read from the library's lists.
 */

import { jobDifficulty, jobReplay, playFileNameValues } from '@ord/core';
import type { BeatmapSetInfo, ExportJob, FileNameValues, ReplayInfo } from '@ord/core';

/** The token values of `job`; null when its beatmap or replay is not among those listed. */
export function fileNameValues(
  job: ExportJob,
  sets: readonly BeatmapSetInfo[],
  replays: readonly ReplayInfo[],
  now: number,
): FileNameValues | null {
  const difficulty = jobDifficulty(job, sets);
  if (!difficulty) return null;
  const { source } = job;
  const { utcOffset } = source;
  if (source.kind === 'auto') {
    return playFileNameValues(difficulty, { autoMods: source.mods, now, utcOffset });
  }
  const replay = jobReplay(job, replays);
  return replay ? playFileNameValues(difficulty, { replay, utcOffset }) : null;
}
