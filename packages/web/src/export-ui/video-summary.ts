/**
 * The export dialog's summary of the video: its length with the intro, outro and transitions,
 * its frame count, and how much longer motion blur makes the rendering. The play's extent is
 * estimated from the library's listing (the difficulty's length and the mods' clock rate), so
 * the length is "about": the player's exact start and a failed replay's end are not known here.
 */

import { PLAY_TAIL_MS, buildProgram, frameCount } from '@ord/core';
import type { ExportJob, PlayExtent } from '@ord/core';
import { formatDuration } from './queue-model.ts';

/** What the listing tells of the play: the difficulty's length, ms, and the clock rate. */
export interface PlayEstimate {
  lengthMs: number;
  clockRate: number;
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
    durationMs = buildProgram(job.program, estimatedExtent(play)).durationMs;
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
