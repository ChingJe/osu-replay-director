/**
 * The beatmap's own video on a project's time line: an ordinary video clip on a track of its own
 * (see `beatmapVideoSpan`, `BEATMAP_VIDEO_TRACK` and `isBeatmapVideoTrack` of core), put there
 * once the video is in the library (`beatmap-video-import.ts`). A new project and the Media tab's
 * Project row both come through `addBeatmapVideo`, which does the whole thing, once per project and
 * file at a time.
 *
 * The video's sound is not used: no sound clip is made.
 */

import type { AssetInfo } from '@ord/core';
import type { ProjectMediaParams } from '@ord/core/edit';
import type { Added, Placed } from '../../assets/beatmap-video-result.ts';
import { beatmapVideoLength } from '../../assets/beatmap-video-length.ts';
import type { MediaPrefs } from '../../prefs/media-prefs.ts';
import { describeFailure } from '../../messages.ts';
import { logToApp } from '../../page-log.ts';
import { timelineWithVideo } from '../../project/new-project-media.ts';
import { LaterEdit } from '../../project/later-edit.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { importBeatmapVideo } from '../../assets/beatmap-video-import.ts';
import type { BeatmapVideoFile } from '../../assets/beatmap-video-import.ts';

const IDLE_MAX_MS = 60_000;

/** What the placing needs besides the project and the file. */
export interface PlaceOptions {
  /** The settings' project media params now (the dim of the background under the gameplay). */
  params(): ProjectMediaParams;
  /** False for a new project's own placing, which must not move the selection. */
  readonly select: boolean;
  /** For tests: how long to wait for an edit in progress to end, ms. */
  readonly maxWaitMs?: number;
}

export async function placeBeatmapVideo(
  work: LaterEdit,
  asset: Readonly<AssetInfo>,
  offsetMs: number,
  options: PlaceOptions,
): Promise<Placed> {
  const { state } = work;
  const length = await beatmapVideoLength(asset);
  const ready = await work.ready(options.maxWaitMs ?? IDLE_MAX_MS);
  if (ready === 'closed') return { status: 'gone' };
  if (ready === 'other') return { status: 'other' };
  if (length === null) return { status: 'failed', problem: 'the length of the video is not known' };
  if (ready === 'busy') {
    return {
      status: 'failed',
      problem: 'the timeline was being edited; add it from Media › Project',
    };
  }
  const base = state.committed;
  const placed = timelineWithVideo({
    timeline: base.timeline,
    media: base.media,
    asset,
    offsetMs,
    lengthMs: length,
    params: options.params(),
    context: state.editContext(),
  });
  if (placed.status !== 'placed') return placed;
  const select = options.select && work.undisturbed;
  const made = state.commit({ timeline: placed.timeline, media: placed.media }, placed.label);
  if (!made.ok) return { status: 'failed', problem: made.reason };
  if (select) state.select({ clips: [...placed.select] });
  return { status: 'placed' };
}

/** What adding the video needs besides {@link PlaceOptions}. */
export interface AddOptions extends PlaceOptions {
  /** How media files are brought in now. */
  prefs(): MediaPrefs;
}

// A second add of the same file must share the first's answer, or the file is placed twice.
const adding = new WeakMap<object, Map<string, Promise<Added>>>();

async function addFile(
  work: LaterEdit,
  file: Extract<BeatmapVideoFile, { kind: 'found' }>,
  options: AddOptions,
): Promise<Added> {
  const imported = await importBeatmapVideo(file, options.prefs());
  if (work.status === 'closed') return { status: 'gone' };
  if (!imported.ok) return { status: 'unusable', problem: imported.problem };
  return placeBeatmapVideo(work, imported.asset, file.offsetMs, options);
}

/**
 * Adds the beatmap's video `file` to the project: brings it into the library and puts it on the
 * time line. The new project's placing and the Project row's Add both call it, so that the two
 * cannot put two clips of it while one import is under way (the later call gets the earlier's
 * answer), and a file already on the track is not put again. Never rejects.
 */
export function addBeatmapVideo(
  state: StudioState,
  file: BeatmapVideoFile,
  options: AddOptions,
): Promise<Added> {
  if (file.kind === 'none') return Promise.resolve({ status: 'none' });
  if (file.kind === 'missing') {
    return Promise.resolve({ status: 'missing', filename: file.filename });
  }
  const byFile = adding.get(state.lineage) ?? new Map<string, Promise<Added>>();
  adding.set(state.lineage, byFile);
  const running = byFile.get(file.url);
  if (running !== undefined) return running;
  const started = addFile(new LaterEdit(state), file, options)
    .catch((error: unknown): Added => {
      logToApp('error', 'The beatmap’s video was not added to the project.', error);
      return { status: 'failed', problem: describeFailure(error) };
    })
    .finally(() => byFile.delete(file.url));
  byFile.set(file.url, started);
  return started;
}
