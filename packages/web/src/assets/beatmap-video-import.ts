/**
 * Finding the beatmap's own video in its set and bringing it into the library: linked where it is
 * when the application can read it (as a file the user links: never written, "Media offline" when
 * it goes, no copy), converted by ffmpeg into the library's folder when it cannot (old AVI, FLV and
 * WMV files; never written next to the beatmap). A set the application keeps itself (an imported
 * one) is copied instead, as it may be removed from the library. The library lists the file under
 * the beatmap's name, in the Media tab's own section. Putting it on the time line is
 * `beatmap-video.ts`.
 *
 * The video's sound is never brought in: osu! plays none, so the import keeps no sound track.
 *
 * The sequence (inspect, import, track the job) is the Media tab's import panel's in small:
 * `startImports` of the panel could run it, but it also toasts the end of the job under the file's
 * name on disk (a hash for a lazer set) and puts the file in the project's list, which the
 * placing does itself, so this keeps its own short copy.
 */

import { parseLibraryId } from '@ord/core';
import type {
  AssetInfo,
  Beatmap,
  BeatmapSetManifest,
  BeatmapVideoOrigin,
  MediaInspection,
} from '@ord/core';
import { hasAsset, rememberAsset } from './asset-catalogue.ts';
import { call } from '../ipc.ts';
import { beatmapSetFileUrlByName } from '../library/files.ts';
import { describeFailure, describeIpcError } from '../messages.ts';
import { logToApp } from '../page-log.ts';
import { judgePrefsOf } from '../prefs/media-prefs.ts';
import type { MediaPrefs } from '../prefs/media-prefs.ts';
import { cancelImport, trackImport } from './import-jobs.ts';
import { importable } from './import-model.ts';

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
      /** What the library calls the file: the beatmap's name, and where its set is. */
      readonly origin: BeatmapVideoOrigin;
    };

/** The beatmap's video: its file in the set `manifest` and its offset. */
export function beatmapVideoFile(
  parsed: Pick<Beatmap, 'events' | 'metadata'>,
  manifest: BeatmapSetManifest,
): BeatmapVideoFile {
  const { video } = parsed.events;
  if (video === null) return { kind: 'none' };
  const url = beatmapSetFileUrlByName(manifest, video.filename);
  if (url === null) return { kind: 'missing', filename: video.filename };
  const { artist, title, version } = parsed.metadata;
  const source = parseLibraryId(manifest.id)?.source;
  return {
    kind: 'found',
    url,
    filename: video.filename,
    offsetMs: video.offset,
    origin: {
      title: `${artist} - ${title} [${version}]`,
      source: source === 'stable' || source === 'lazer' ? source : 'imported',
    },
  };
}

/** How bringing the video into the library came out. */
export type VideoImport =
  | { readonly ok: true; readonly asset: AssetInfo }
  | { readonly ok: false; readonly problem: string };

/**
 * Imports of this session by the file's URL alone (not by the settings it was imported with, nor
 * by the project): a second use of the same file does not copy or convert it again.
 */
const imports = new Map<string, Promise<VideoImport>>();

/** Why an import that its caller gave up on (see `importBeatmapVideo`'s `signal`) ends. */
const GIVEN_UP = 'it was given up on';

function describeProblem(inspection: MediaInspection): string {
  if (inspection.outcome === 'blocked') {
    return inspection.blockedBy === 'noFfmpeg'
      ? 'ffmpeg is needed to convert it'
      : 'ffmpeg cannot convert it';
  }
  return inspection.refusal ?? 'it cannot be used';
}

async function importFile(
  file: Extract<BeatmapVideoFile, { kind: 'found' }>,
  prefs: Readonly<MediaPrefs>,
  signal: AbortSignal | undefined,
): Promise<VideoImport> {
  const { url, origin } = file;
  try {
    // No sound is judged or kept: only the picture is used.
    const inspection = await call('media.inspectSetFile', {
      url,
      prefs: judgePrefsOf({ ...prefs, sounds: 'none' }),
    });
    if (!importable(inspection)) return { ok: false, problem: describeProblem(inspection) };
    if (signal?.aborted) return { ok: false, problem: GIVEN_UP };
    // A file read as it is stays where it is (the same file linked again is the same item) unless it
    // cannot be linked now (on a network share, or still being written); a converted file is made
    // into the library, and an imported set's file is copied as the library may remove the set.
    const link =
      inspection.outcome === 'ready' && inspection.linkable && origin.source !== 'imported';
    const { jobs } = await call('media.import', {
      items: [
        {
          token: inspection.token,
          store: link ? 'link' : 'copy',
          beatmapVideo: origin,
          quality: prefs.quality,
          size: 'full',
          sounds: { tracks: [], mix: false },
        },
      ],
    });
    const job = jobs[0];
    if (job === undefined) return { ok: false, problem: 'it could not be imported' };
    // Given up while the job was being made: it must not go on beside whatever comes next.
    if (signal?.aborted) {
      void cancelImport(job.jobId).catch(() => {});
      return { ok: false, problem: GIVEN_UP };
    }
    return await new Promise<VideoImport>((resolve) => {
      trackImport(
        {
          jobId: job.jobId,
          // The file's own name differs from the beatmap's (a lazer set stores it under its hash).
          name: origin.title,
          kind: inspection.outcome === 'convert' ? 'convert' : link ? 'link' : 'copy',
          copyOf: null,
          label: inspection.outcome === 'convert' ? (inspection.conversion?.label ?? null) : null,
        },
        (end) => {
          if (end.asset === null) {
            const problem =
              end.error === null ? 'it could not be imported' : describeIpcError(end.error);
            resolve({ ok: false, problem });
            return;
          }
          rememberAsset(end.asset);
          resolve({ ok: true, asset: end.asset });
        },
      );
    });
  } catch (error) {
    logToApp('error', 'A beatmap’s video could not be imported.', error);
    return { ok: false, problem: describeFailure(error) };
  }
}

/**
 * Brings the video `file` into the library (see the module's notes), with the progress the Media
 * tab shows for imports. Never rejects. Once `signal` aborts, an import that has not made its job
 * does not, and one that has is cancelled.
 */
export async function importBeatmapVideo(
  file: Extract<BeatmapVideoFile, { kind: 'found' }>,
  prefs: Readonly<MediaPrefs>,
  signal?: AbortSignal,
): Promise<VideoImport> {
  let pending = imports.get(file.url);
  // A file taken out of the library since is brought in again.
  if (pending !== undefined) {
    const known = await pending;
    if (known.ok && !hasAsset(known.asset.sha256)) pending = undefined;
  }
  if (pending === undefined) {
    pending = importFile(file, prefs, signal);
    imports.set(file.url, pending);
    // A failure is tried again next time (ffmpeg may have been installed since).
    void pending.then((result) => {
      if (!result.ok) imports.delete(file.url);
    });
  }
  return pending;
}
