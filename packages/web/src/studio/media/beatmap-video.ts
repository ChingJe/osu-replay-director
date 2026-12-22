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
import { timelineWithVideo } from '../../project/new-project-media.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { importBeatmapVideo } from '../../assets/beatmap-video-import.ts';
import type { BeatmapVideoFile } from '../../assets/beatmap-video-import.ts';

/** How often a placing that waits for the user's edit to end looks again, ms. */
const IDLE_POLL_MS = 100;
/** How long such a placing waits at most (default), ms. */
const IDLE_MAX_MS = 60_000;

/** What the placing needs besides the project and the file. */
export interface PlaceOptions {
  /** The settings' project media params now (the dim of the background under the gameplay). */
  params(): ProjectMediaParams;
  /** Whether the screen the project is open in is gone for good: nothing is put in the project then. */
  gone(): boolean;
  /** Selects the clip once placed (the Project row's Add does; a new project's own placing must not move the selection). */
  readonly select: boolean;
  /** For tests: how long to wait for an edit in progress to end, ms. */
  readonly maxWaitMs?: number;
}

/**
 * Waits until the user is not in the middle of an edit (a drag, a field being typed in): making a
 * step of the history ends it and would lose what was being done. Resolves true when it ended,
 * false when it did not within `maxMs` or the screen went.
 */
async function waitForIdle(
  state: StudioState,
  gone: () => boolean,
  maxMs: number,
): Promise<boolean> {
  for (let waited = 0; state.dragging; waited += IDLE_POLL_MS) {
    if (waited >= maxMs || gone()) return false;
    await new Promise((resolve) => setTimeout(resolve, IDLE_POLL_MS));
  }
  return !gone();
}

/**
 * Puts the imported video `asset` on the time line of `state` as one step of the history: its
 * clip (the whole frame, covering it, dimmed as the background under the gameplay is) on the
 * beatmap video track, which starts where the first play clip puts the
 * video's first frame (a time line with its play cut into several pieces gets it by the first).
 * Nothing is made when the screen is gone, when a clip of the file is on the track already, or when
 * the video lies outside the play. Everything that waits is done first: the project is read, and
 * changed, in one go after the last wait.
 */
export async function placeBeatmapVideo(
  state: StudioState,
  asset: Readonly<AssetInfo>,
  offsetMs: number,
  options: PlaceOptions,
): Promise<Placed> {
  const length = await beatmapVideoLength(asset);
  if (options.gone()) return { status: 'gone' };
  if (length === null) return { status: 'failed', problem: 'the length of the video is not known' };
  const idle = await waitForIdle(state, options.gone, options.maxWaitMs ?? IDLE_MAX_MS);
  if (options.gone()) return { status: 'gone' };
  if (!idle) {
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
  const made = state.commit({ timeline: placed.timeline, media: placed.media }, placed.label);
  if (!made.ok) return { status: 'failed', problem: made.reason };
  if (options.select) state.select({ clips: [...placed.select] });
  return { status: 'placed' };
}

/** What adding the video needs besides {@link PlaceOptions}. */
export interface AddOptions extends PlaceOptions {
  /** How media files are brought in now. */
  prefs(): MediaPrefs;
}

/** The adds under way, by project and file: a second add of the same file shares the first's answer. */
const adding = new WeakMap<StudioState, Map<string, Promise<Added>>>();

async function addFile(
  state: StudioState,
  file: Extract<BeatmapVideoFile, { kind: 'found' }>,
  options: AddOptions,
): Promise<Added> {
  const imported = await importBeatmapVideo(file, options.prefs());
  if (options.gone()) return { status: 'gone' };
  if (!imported.ok) return { status: 'unusable', problem: imported.problem };
  return placeBeatmapVideo(state, imported.asset, file.offsetMs, options);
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
  const byFile = adding.get(state) ?? new Map<string, Promise<Added>>();
  adding.set(state, byFile);
  const running = byFile.get(file.url);
  if (running !== undefined) return running;
  const started = addFile(state, file, options)
    .catch((error: unknown): Added => ({
      status: 'failed',
      problem: error instanceof Error ? error.message : String(error),
    }))
    .finally(() => byFile.delete(file.url));
  byFile.set(file.url, started);
  return started;
}
