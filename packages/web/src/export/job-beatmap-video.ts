/**
 * The beatmap's video in the project of an export job that has no saved project (the command
 * line's new project). The studio's new project gets it with the setting `Use the beatmap's video` on;
 * this does the same with the same parts: the file is found and brought into the library
 * (`importBeatmapVideo`), and placed by `timelineWithVideo`.
 *
 * The job needs the video before it is made, so this waits for the library to have it, for as long
 * as the import moves on. A video that cannot be used leaves the project as it was, with a note
 * of why (the studio's toast, word for word) for the output of the command and the job's log.
 */

import type { EditContext } from '@ord/core/edit';
import { EXPORT_VIDEO_STALL_MS } from '@ord/core';
import type { AssetInfo, AssetRef } from '@ord/core';
import type { PlayData } from '../playback/load.ts';
import type { Prefs } from '../prefs/prefs.ts';
import { beatmapVideoLength } from '../assets/beatmap-video-length.ts';
import { projectMediaParamsOf, timelineWithVideo } from '../project/new-project-media.ts';
import type { StudioProject } from '../project/project.ts';
import { describeFailure } from '../messages.ts';
import { logToApp } from '../page-log.ts';
import type { TimelineRules } from '@ord/core/edit';
import { describeAdded } from '../assets/beatmap-video-result.ts';
import type { Added } from '../assets/beatmap-video-result.ts';
import { beatmapVideoFile, importBeatmapVideo } from '../assets/beatmap-video-import.ts';
import type { BeatmapVideoFile } from '../assets/beatmap-video-import.ts';
import { cancelImport, onImportsChanged, runningImports } from '../assets/import-jobs.ts';

/** How long the preparing may go without a sign of progress before the video is left out, ms. */
const IMPORT_STALL_MS = EXPORT_VIDEO_STALL_MS;

/** The files that were given up on as stuck in this session: not tried again (each try would cost the stall time). */
const stuck = new Set<string>();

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

/** What preparing the video came out with: the library's file and how long it plays. */
type Prepared =
  | { readonly ok: true; readonly asset: AssetInfo; readonly lengthMs: number }
  | { readonly ok: false; readonly problem: Added };

/**
 * Brings the video `file` into the library and reads its length (looking at the file, importing
 * it and reading it are all under one guard): given up when nothing moves for `stallMs` (a slow
 * conversion that reports progress is not stuck). Given up, the import does not start if it has
 * not, a job already made is cancelled, and the file is not tried again in this session.
 */
async function prepare(
  file: Extract<BeatmapVideoFile, { kind: 'found' }>,
  prefs: Parameters<typeof importBeatmapVideo>[1],
  stallMs: number,
): Promise<Prepared> {
  if (stuck.has(file.url)) {
    return { ok: false, problem: { status: 'unusable', problem: stuckProblem(stallMs) } };
  }
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stop = (): void => {};
  const given = new Promise<Prepared>((resolve) => {
    const arm = (): void => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        stuck.add(file.url);
        abort.abort();
        for (const job of runningImports()) {
          if (job.name === file.origin.title) void cancelImport(job.jobId).catch(() => {});
        }
        resolve({ ok: false, problem: { status: 'unusable', problem: stuckProblem(stallMs) } });
      }, stallMs);
    };
    arm();
    stop = onImportsChanged(arm);
  });
  const work = (async (): Promise<Prepared> => {
    const imported = await importBeatmapVideo(file, prefs, abort.signal);
    if (!imported.ok)
      return { ok: false, problem: { status: 'unusable', problem: imported.problem } };
    const lengthMs = await beatmapVideoLength(imported.asset);
    if (lengthMs === null) {
      return {
        ok: false,
        problem: { status: 'failed', problem: 'the length of the video is not known' },
      };
    }
    return { ok: true, asset: imported.asset, lengthMs };
  })();
  try {
    return await Promise.race([work, given]);
  } finally {
    clearTimeout(timer);
    stop();
  }
}

function stuckProblem(stallMs: number): string {
  return `preparing it made no progress for ${Math.round(stallMs / 1000)} seconds`;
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
    const prepared = await prepare(file, prefs.media, start.stallMs ?? IMPORT_STALL_MS);
    if (!prepared.ok) return left(prepared.problem);
    const { asset, lengthMs } = prepared;
    const placed = timelineWithVideo({
      timeline: project.timeline,
      media: project.media,
      asset,
      offsetMs: file.offsetMs,
      lengthMs,
      params: projectMediaParamsOf(
        project,
        start.rulesBase,
        context.facts.first.play.failTime !== null,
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
    logToApp('error', 'The beatmap’s video was not added to a video.', error);
    return left({ status: 'failed', problem: describeFailure(error) });
  }
}
