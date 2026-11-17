/**
 * The beatmap's own video on a project's time line: an ordinary video clip on a track of its own
 * (see `beatmapVideoSpan`, `BEATMAP_VIDEO_TRACK` and `isBeatmapVideoTrack` of core), put there
 * once the video is in the library (`beatmap-video-import.ts`). A new project and the Media tab's
 * Project row both come through `addBeatmapVideo`, which does the whole thing, once per project and
 * file at a time.
 *
 * The video's sound is not used: the element is muted and no sound clip is made.
 */

import { REFERENCE_FRAME } from '@ord/core';
import type { AssetInfo, VideoLayout } from '@ord/core';
import {
  BEATMAP_VIDEO_TRACK,
  applyEdit,
  beatmapVideoSpan,
  isBeatmapVideoTrack,
} from '@ord/core/edit';
import type { EditTimeline, ProjectMediaParams } from '@ord/core/edit';
import { mediaLengths } from '../assets/asset-catalogue.ts';
import { mediaShape } from '../assets/media-shape.ts';
import type { MediaPrefs } from '../prefs/media-prefs.ts';
import {
  addCustomElement,
  renameElement,
  setOption,
  updateElement,
} from '../project/layout-edit.ts';
import type { StudioState } from '../project/studio-state.ts';
import { importBeatmapVideo } from './beatmap-video-import.ts';
import type { BeatmapVideoFile } from './beatmap-video-import.ts';
import { withMedia, MEDIA_FULL } from './media/media-list.ts';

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

/** How putting the video on the time line came out. */
export type Placed =
  | { readonly status: 'placed' }
  /** A clip of this file is on the beatmap video track already. */
  | { readonly status: 'already' }
  | { readonly status: 'gone' }
  | { readonly status: 'failed'; readonly problem: string };

/** Whether a clip of the library file `sha256` is on a beatmap video track of `timeline`. */
function hasVideoClip(
  timeline: Readonly<EditTimeline>,
  layout: Readonly<VideoLayout>,
  sha256: string,
): boolean {
  return timeline.video.some(
    (track) =>
      isBeatmapVideoTrack(track) &&
      track.clips.some(
        (clip) =>
          clip.kind === 'element' &&
          layout.elements.find((element) => element.id === clip.elementId)?.options.file === sha256,
      ),
  );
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
 * element (the whole frame, covering it, muted, dimmed as the background under the gameplay is)
 * and its clip on the beatmap video track, which starts where the first play clip puts the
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
  const shape = await mediaShape(asset.sha256, asset.type);
  if (options.gone()) return { status: 'gone' };
  const length = shape?.durationMs ?? mediaLengths().get(asset.sha256) ?? null;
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
  if (hasVideoClip(base.timeline, base.layout, asset.sha256)) return { status: 'already' };
  const { frameMs } = state.editContext();
  const span = beatmapVideoSpan(base.timeline, {
    offsetMs,
    lengthMs: Math.round(length / frameMs) * frameMs,
  });
  if (span === null) return { status: 'failed', problem: 'it does not overlap the play' };
  const added = addCustomElement(base.layout, 'video', 'gameplay', shape);
  if (added === null) {
    return { status: 'failed', problem: 'the layout has no room for another video' };
  }
  const params = options.params();
  let layout = setOption(added.layout, added.id, 'file', asset.sha256);
  layout = setOption(layout, added.id, 'fit', 'cover');
  layout = setOption(layout, added.id, 'dim', Math.round(params.gameplayBackground.dim * 100));
  layout = updateElement(layout, added.id, { rect: { ...REFERENCE_FRAME, x: 0, y: 0 } });
  layout = renameElement(layout, added.id, BEATMAP_VIDEO_TRACK);
  // First in the layout's order, which is the back: the player (without the time line's draw
  // order) draws it behind the playfield too, over the background picture only.
  layout = {
    elements: [
      ...layout.elements.filter((element) => element.id === added.id),
      ...layout.elements.filter((element) => element.id !== added.id),
    ],
  };
  const media = withMedia(base.media, [
    { sha256: asset.sha256, type: asset.type, name: asset.name },
  ]);
  if (media === null) return { status: 'failed', problem: MEDIA_FULL };
  const placed = applyEdit(
    base.timeline,
    layout,
    {
      op: 'placeMedia',
      item: {
        kind: 'element',
        elementId: added.id,
        inPoint: span.inPoint,
        speed: span.speed,
        duration: span.duration,
        sounds: [],
        track: 'beatmapVideo',
      },
      at: span.start,
      track: null,
      params,
    },
    state.editContext(),
  );
  if (!placed.ok) return { status: 'failed', problem: placed.reason };
  state.commit({ layout, timeline: placed.timeline, media }, placed.label, true);
  if (options.select) state.select({ clips: [...(placed.select ?? [])] });
  return { status: 'placed' };
}

/** How adding the beatmap's video came out, from looking for the file on. */
export type Added =
  | Placed
  /** The beatmap has no video. */
  | { readonly status: 'none' }
  /** It names a file its set does not hold. */
  | { readonly status: 'missing'; readonly filename: string }
  /** The file could not be brought into the library. */
  | { readonly status: 'unusable'; readonly problem: string };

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

/**
 * What to tell the user about how adding came out, as a sentence; null when there is nothing to
 * say (it was added, there is no video, or the screen went). The new project's placing and the
 * Project row say the same, one as a warning and the other as an error.
 */
export function describeAdded(added: Added): string | null {
  switch (added.status) {
    case 'missing':
      return `The beatmap’s video (${added.filename}) is missing, so it has no video clip.`;
    case 'unusable':
      return `The beatmap’s video could not be used: ${added.problem}.`;
    case 'failed':
      return `The beatmap’s video was not put on the timeline: ${added.problem}.`;
    case 'already':
      return 'The beatmap’s video is already on the timeline.';
    case 'placed':
    case 'none':
    case 'gone':
      return null;
  }
}
