/**
 * The beatmap's video in the project of an export job that has no saved project (the command
 * line's new project). The studio's new project gets it with the setting `Use beatmap video` on;
 * this does the same with the same parts: the file is found and brought into the library
 * (`importBeatmapVideo`), and placed by `timelineWithVideo`.
 *
 * The job needs the video before it is made, so this waits for the library to have it, for as long
 * as the import moves on. A video that cannot be used leaves the project as it was, with a note
 * of why (the studio's toast, word for word) for the output of the command and the job's log.
 */

import type { EditContext } from '@ord/core/edit';
import type { AssetRef } from '@ord/core';
import type { PlayData } from '../playback/load.ts';
import type { Prefs } from '../prefs/prefs.ts';
import { beatmapVideoLength } from '../assets/beatmap-video-length.ts';
import { projectMediaParamsOf, timelineWithVideo } from '../project/new-project-media.ts';
import type { StudioProject } from '../project/project.ts';
import type { TimelineRules } from '@ord/core/edit';
import { describeAdded } from '../studio/media/beatmap-video.ts';
import type { Added } from '../studio/media/beatmap-video.ts';
import { beatmapVideoFile, importBeatmapVideo } from '../studio/media/beatmap-video-import.ts';
import type { VideoImport } from '../studio/media/beatmap-video-import.ts';
import {
  cancelImport,
  onImportsChanged,
  runningImports,
} from '../studio/media/import/import-jobs.ts';

/** How long the import may go without a sign of progress before the video is left out, ms. */
export const IMPORT_STALL_MS = 60_000;

/** What the placing reads: the new project, the beatmap's video, the settings. */
export interface JobVideoStart {
  readonly project: Pick<StudioProject, 'timeline' | 'scenes' | 'media'>;
  readonly data: Pick<PlayData, 'parsed' | 'manifest'>;
  readonly prefs: Prefs;
  /** The time line rules a card or failure effect the project lacks is read back with. */
  readonly rulesBase: Readonly<TimelineRules>;
  readonly context: EditContext;
  /** For tests: how long the import may stand still, ms. */
  readonly stallMs?: number;
}

/** The project's time line and media list with the video, and what to tell when it is left out. */
export interface JobVideo {
  readonly timeline: StudioProject['timeline'];
  readonly media: AssetRef[];
  /** The reason the video is not on the time line; null when it is, or the beatmap has none (or the setting is off). */
  readonly note: string | null;
}

/**
 * `importBeatmapVideo`, but given up when nothing moves for `stallMs` (a slow conversion that
 * reports progress is not stuck); the import still under way is then cancelled.
 */
async function importWhileMoving(
  file: Parameters<typeof importBeatmapVideo>[0],
  prefs: Parameters<typeof importBeatmapVideo>[1],
  stallMs: number,
): Promise<VideoImport> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stop = (): void => {};
  const stuck = new Promise<VideoImport>((resolve) => {
    const arm = (): void => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        for (const job of runningImports()) {
          if (job.name === file.origin.title) void cancelImport(job.jobId).catch(() => {});
        }
        resolve({
          ok: false,
          problem: `preparing it made no progress for ${Math.round(stallMs / 1000)} seconds`,
        });
      }, stallMs);
    };
    arm();
    stop = onImportsChanged(arm);
  });
  try {
    return await Promise.race([importBeatmapVideo(file, prefs), stuck]);
  } finally {
    clearTimeout(timer);
    stop();
  }
}

/** Puts the beatmap's video on a new job project when the setting is on and the beatmap has one. Never rejects. */
export async function timelineWithBeatmapVideo(start: JobVideoStart): Promise<JobVideo> {
  const { project, data, prefs, context } = start;
  const unchanged = { timeline: project.timeline, media: project.media };
  if (!prefs.playback.beatmapVideo) return { ...unchanged, note: null };
  const left = (added: Added): JobVideo => ({ ...unchanged, note: describeAdded(added) });
  try {
    const file = beatmapVideoFile(data.parsed, data.manifest);
    if (file.kind === 'none') return { ...unchanged, note: null };
    if (file.kind === 'missing') return left({ status: 'missing', filename: file.filename });
    const imported = await importWhileMoving(file, prefs.media, start.stallMs ?? IMPORT_STALL_MS);
    if (!imported.ok) return left({ status: 'unusable', problem: imported.problem });
    const lengthMs = await beatmapVideoLength(imported.asset);
    if (lengthMs === null) {
      return left({ status: 'failed', problem: 'the length of the video is not known' });
    }
    const placed = timelineWithVideo({
      timeline: project.timeline,
      media: project.media,
      asset: imported.asset,
      offsetMs: file.offsetMs,
      lengthMs,
      params: projectMediaParamsOf(
        project,
        start.rulesBase,
        context.facts.play.failTime !== null,
        prefs,
      ),
      context,
    });
    if (placed.status === 'placed') {
      return { timeline: placed.timeline, media: placed.media, note: null };
    }
    return left(
      placed.status === 'already' ? placed : { status: 'failed', problem: placed.problem },
    );
  } catch (error) {
    return left({
      status: 'failed',
      problem: error instanceof Error ? error.message : String(error),
    });
  }
}
