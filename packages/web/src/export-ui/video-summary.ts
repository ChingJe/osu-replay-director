/**
 * The export dialog's summary of the video: its length with the intro and outro,
 * its frame count, and how much longer motion blur makes the rendering. The play's extent is
 * estimated from the library's listing (the difficulty's length and the mods' clock rate), so
 * the length is "about": the player's exact start and a failed replay's end are not known here.
 */

import { clockRate, frameCount, jobDifficulty, jobReplay } from '@ord/core';
import { shapeOf, timelineEnd } from '@ord/core/edit';
import type { BeatmapSetInfo, ExportJob, ReplayInfo } from '@ord/core';
import { formatDuration } from './queue-model.ts';
import { formatCount } from '../text-format.ts';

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

/** The length of what the job writes: its range, or the whole video. */
function writtenMs({ timeline, output: { range } }: ExportJob): number {
  const total = timelineEnd(timeline);
  return range === null ? total : Math.max(0, Math.min(range.end, total) - range.start);
}

/** The longest Short, by https://support.google.com/youtube/answer/15424877. */
const LONGEST_SHORT_SECONDS = 180;

/** Whether the job writes a vertical video that is too long to be a Short. */
export function tooLongForShort(job: ExportJob): boolean {
  if (shapeOf(job.timeline) !== 'vertical') return false;
  const { fps } = job.video;
  return frameCount(writtenMs(job), fps) > LONGEST_SHORT_SECONDS * fps;
}

/**
 * The highest frame rate of a Reel and of a video on Threads, by
 * https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media
 * and https://developers.facebook.com/docs/threads/overview.
 */
const REELS_AND_THREADS_MAX_FPS = 60;

export function tooFastForReelsAndThreads({ timeline, video }: ExportJob): boolean {
  return shapeOf(timeline) === 'vertical' && video.fps > REELS_AND_THREADS_MAX_FPS;
}

/** "About 3:12 · 11,520 frames · rendering takes about ×8"; empty while the play is unknown. */
export function videoSummary(job: ExportJob, play: PlayEstimate | null): string {
  if (play === null) return '';
  const { fps, motionBlur } = job.video;
  const durationMs = writtenMs(job);
  const parts = [
    `About ${formatDuration(durationMs / 1000)}`,
    `${formatCount(frameCount(durationMs, fps))} frames`,
  ];
  if (motionBlur.enabled) parts.push(`rendering takes about ×${motionBlur.frames}`);
  return parts.join(' · ');
}
