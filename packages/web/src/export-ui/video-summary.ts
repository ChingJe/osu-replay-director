/**
 * The export dialog's summary of the video: its length with the intro, outro and transitions,
 * its frame count, and how much longer motion blur makes the rendering. The play's extent is
 * estimated from the library's listing (the difficulty's length and the mods' clock rate), so
 * the length is "about": the player's exact start and a failed replay's end are not known here.
 */

import {
  PLAY_TAIL_MS,
  buildProgram,
  clockRate,
  frameCount,
  jobDifficulty,
  jobReplay,
  programFromTimeline,
} from '@ord/core';
import type { BeatmapSetInfo, ExportJob, PlayExtent, ReplayInfo } from '@ord/core';
import { formatDuration } from './queue-model.ts';

/** What the listing tells of the play: the difficulty's length, ms, and the clock rate. */
export interface PlayEstimate {
  lengthMs: number;
  clockRate: number;
}

/** The play's length and clock rate from the library's lists; null when it is not listed. */
export function playEstimate(
  job: ExportJob,
  sets: readonly BeatmapSetInfo[],
  replays: readonly ReplayInfo[],
): PlayEstimate | null {
  const difficulty = jobDifficulty(job, sets);
  if (!difficulty) return null;
  const { source } = job;
  const mods = source.kind === 'auto' ? source.mods : jobReplay(job, replays)?.mods;
  return mods ? { lengthMs: difficulty.lengthMs, clockRate: clockRate(mods) } : null;
}

export function estimatedExtent(play: PlayEstimate): PlayExtent {
  return {
    start: 0,
    end: play.lengthMs + PLAY_TAIL_MS * play.clockRate,
    failTime: null,
    clockRate: play.clockRate,
  };
}

/** "About 3:12 · 11,520 frames · rendering takes about ×8"; empty while the play is unknown. */
export function videoSummary(job: ExportJob, play: PlayEstimate | null): string {
  if (play === null) return '';
  let durationMs: number;
  try {
    durationMs = buildProgram(programFromTimeline(job.timeline), estimatedExtent(play)).durationMs;
  } catch {
    return 'The video’s length is not known yet.';
  }
  const { fps, motionBlur } = job.video;
  const parts = [
    `About ${formatDuration(durationMs / 1000)}`,
    `${frameCount(durationMs, fps).toLocaleString('en-US')} frames`,
  ];
  if (motionBlur.enabled) parts.push(`rendering takes about ×${motionBlur.frames}`);
  return parts.join(' · ');
}
