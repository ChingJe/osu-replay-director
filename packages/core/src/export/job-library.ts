/**
 * The library entries an export job names, looked up in the library's lists: its difficulty and,
 * for a replay's job, its replay. Either may be listed under another of its sources' ids
 * (`findListed`).
 */

import { findListed } from '../library/ids.ts';
import type { BeatmapSetInfo, DifficultyInfo, ReplayInfo } from '../api-library.ts';
import type { ExportJob } from './job.ts';

/** The difficulty `job` plays; undefined when its set or difficulty is not listed. */
export function jobDifficulty(
  job: Pick<ExportJob, 'source'>,
  sets: readonly BeatmapSetInfo[],
): DifficultyInfo | undefined {
  const { setId, md5 } = job.source.beatmap;
  return findListed(sets, setId)?.difficulties.find((difficulty) => difficulty.md5 === md5);
}

/** The replay `job` plays; undefined for Auto's job or when the replay is not listed. */
export function jobReplay(
  job: Pick<ExportJob, 'source'>,
  replays: readonly ReplayInfo[],
): ReplayInfo | undefined {
  const { source } = job;
  return source.kind === 'replay' ? findListed(replays, source.replayId) : undefined;
}
