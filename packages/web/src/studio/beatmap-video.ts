/**
 * The beatmap's own video in a project: finding it in the beatmap's set, bringing it into the
 * library like any file the user adds (copied as it is when the application can read it, converted
 * by ffmpeg into the library's folder when it cannot: old AVI, FLV and WMV files, never written
 * next to the beatmap), and putting it on the time line as an ordinary video clip on a track of
 * its own (see `beatmapVideoSpan` and `BEATMAP_VIDEO_TRACK` of core).
 *
 * The video's sound is never brought in: osu! plays none, so the import keeps no sound track and
 * the element is muted.
 */

import { REFERENCE_FRAME } from '@ord/core';
import type { AssetInfo, Beatmap, BeatmapSetManifest, MediaInspection } from '@ord/core';
import { applyEdit, beatmapVideoSpan } from '@ord/core/edit';
import type { ProjectMediaParams } from '@ord/core/edit';
import { hasAsset, mediaLengths, rememberAsset } from '../assets/asset-catalogue.ts';
import { mediaShape } from '../assets/media-shape.ts';
import { call } from '../ipc.ts';
import { describeError } from '../messages.ts';
import { beatmapSetFileUrlByName } from '../library/files.ts';
import { judgePrefsOf } from '../prefs/media-prefs.ts';
import type { MediaPrefs } from '../prefs/media-prefs.ts';
import {
  addCustomElement,
  renameElement,
  setOption,
  updateElement,
} from '../project/layout-edit.ts';
import type { StudioState } from '../project/studio-state.ts';
import { trackImport } from './media/import/import-jobs.ts';
import { importable } from './media/import/import-model.ts';
import { withMedia, MEDIA_FULL } from './media/media-list.ts';

/** What a beatmap says about its video. */
export type BeatmapVideoFile =
  /** The beatmap has no video. */
  | { readonly kind: 'none' }
  /** The beatmap has a video event but its set does not hold the file. */
  | { readonly kind: 'missing'; readonly filename: string }
  | {
      readonly kind: 'found';
      /** The `ord://` URL of the file in the set (the main process finds it). */
      readonly url: string;
      readonly filename: string;
      /** Beatmap time of the video's first frame, ms. */
      readonly offsetMs: number;
    };

/** The beatmap's video: its file in the set `manifest` and its offset. */
export function beatmapVideoFile(
  parsed: Pick<Beatmap, 'events'>,
  manifest: BeatmapSetManifest,
): BeatmapVideoFile {
  const { video } = parsed.events;
  if (video === null) return { kind: 'none' };
  const url = beatmapSetFileUrlByName(manifest, video.filename);
  if (url === null) return { kind: 'missing', filename: video.filename };
  return { kind: 'found', url, filename: video.filename, offsetMs: video.offset };
}

/** The name of the track the video is on, and of its element: what the studio shows. */
export const BEATMAP_VIDEO_NAME = 'Beatmap video';

/** How bringing the video into the library came out. */
export type VideoImport =
  | { readonly ok: true; readonly asset: AssetInfo }
  | { readonly ok: false; readonly problem: string };

/** Imports in this session by the file's URL: a second Add does not copy or convert it again. */
const imports = new Map<string, Promise<VideoImport>>();

function describeProblem(inspection: MediaInspection): string {
  if (inspection.outcome === 'blocked') {
    return inspection.blockedBy === 'noFfmpeg'
      ? 'ffmpeg is needed to convert it'
      : 'ffmpeg cannot convert it';
  }
  return inspection.refusal ?? 'it cannot be used';
}

async function importFile(
  url: string,
  filename: string,
  prefs: Readonly<MediaPrefs>,
): Promise<VideoImport> {
  try {
    // No sound is judged or kept: only the picture is used.
    const inspection = await call('media.inspectSetFile', {
      url,
      prefs: judgePrefsOf({ ...prefs, sounds: 'none' }),
    });
    if (!importable(inspection)) return { ok: false, problem: describeProblem(inspection) };
    const { jobs } = await call('media.import', {
      items: [
        {
          token: inspection.token,
          // A copy: the project must not depend on the osu! folder, and a converted file is kept.
          store: 'copy',
          quality: prefs.quality,
          size: 'full',
          sounds: { tracks: [], mix: false },
        },
      ],
    });
    const job = jobs[0];
    if (job === undefined) return { ok: false, problem: 'it could not be imported' };
    return await new Promise<VideoImport>((resolve) => {
      trackImport(
        {
          jobId: job.jobId,
          // The file's own name: a lazer set stores it under its hash.
          name: filename,
          kind: inspection.outcome === 'convert' ? 'convert' : 'copy',
          copyOf: null,
          label: inspection.outcome === 'convert' ? (inspection.conversion?.label ?? null) : null,
        },
        (end) => {
          if (end.asset === null) {
            resolve({ ok: false, problem: end.error?.message ?? 'it could not be imported' });
            return;
          }
          rememberAsset(end.asset);
          resolve({ ok: true, asset: end.asset });
        },
      );
    });
  } catch (error) {
    return { ok: false, problem: describeError(error) };
  }
}

/**
 * Brings the video `file` into the library (once per session for the same file) as the import
 * panel would: a file the application reads is copied, any other is converted with the progress
 * the Media tab shows for imports. Never rejects.
 */
export async function importBeatmapVideo(
  file: Extract<BeatmapVideoFile, { kind: 'found' }>,
  prefs: Readonly<MediaPrefs>,
): Promise<VideoImport> {
  let pending = imports.get(file.url);
  // A file taken out of the library since is brought in again.
  if (pending !== undefined) {
    const known = await pending;
    if (known.ok && !hasAsset(known.asset.sha256)) pending = undefined;
  }
  if (pending === undefined) {
    pending = importFile(file.url, file.filename, prefs);
    imports.set(file.url, pending);
    // A failure is tried again next time (ffmpeg may have been installed since).
    void pending.then((result) => {
      if (!result.ok) imports.delete(file.url);
    });
  }
  return pending;
}

/**
 * Puts the imported video `asset` on the time line of `state` as one step of the history: its
 * element (the whole frame, covering it, muted, dimmed as the background under the gameplay is)
 * and its clip on the "Beatmap video" track. A sentence for the user when it cannot be put there
 * (the video lies outside the play, the project is full).
 */
export async function placeBeatmapVideo(
  state: StudioState,
  asset: Readonly<AssetInfo>,
  offsetMs: number,
  params: Readonly<ProjectMediaParams>,
): Promise<{ readonly ok: true } | { readonly ok: false; readonly problem: string }> {
  const shape = await mediaShape(asset.sha256, asset.type);
  const length = shape?.durationMs ?? mediaLengths().get(asset.sha256) ?? null;
  if (length === null) return { ok: false, problem: 'the length of the video is not known' };
  // The project is read after the wait, so that nothing changed meanwhile is overwritten.
  const base = state.committed;
  const { frameMs } = state.editContext();
  const span = beatmapVideoSpan(base.timeline, {
    offsetMs,
    lengthMs: Math.round(length / frameMs) * frameMs,
  });
  if (span === null) return { ok: false, problem: 'it does not overlap the play' };
  const added = addCustomElement(base.layout, 'video', 'gameplay', shape);
  if (added === null) return { ok: false, problem: 'the layout has no room for another video' };
  let layout = setOption(added.layout, added.id, 'file', asset.sha256);
  layout = setOption(layout, added.id, 'fit', 'cover');
  layout = setOption(layout, added.id, 'dim', Math.round(params.gameplayBackground.dim * 100));
  layout = updateElement(layout, added.id, { rect: { ...REFERENCE_FRAME, x: 0, y: 0 } });
  layout = renameElement(layout, added.id, BEATMAP_VIDEO_NAME);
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
  if (media === null) return { ok: false, problem: MEDIA_FULL };
  const placed = applyEdit(
    base.timeline,
    layout,
    {
      op: 'placeMedia',
      item: {
        kind: 'element',
        elementId: added.id,
        inPoint: span.inPoint,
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
  if (!placed.ok) return { ok: false, problem: placed.reason };
  state.commit({ layout, timeline: placed.timeline, media }, placed.label, true);
  state.select({ clips: [...(placed.select ?? [])] });
  return { ok: true };
}
