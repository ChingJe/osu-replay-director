/**
 * The channels and events of the media files of the library over IPC: the page saves the
 * waveform peaks of a window of a sound track it decoded (`media.savePeaks`), which the main
 * process keeps in the cache folder and serves back as `ord://media-peaks/<key>/<track>`, so that
 * a project opened again shows the waveform without decoding the sound again; and the import
 * jobs (copying, converting or linking a file into the library) report their progress and end as
 * events.
 */

import type { AssetInfo } from './api-assets.ts';
import type { IpcError } from './api.ts';

/** Where an import job is: waiting for its turn, copying, converting with ffmpeg, or building the index of the file. */
export type ImportStage = 'queued' | 'copying' | 'converting' | 'indexing';

/** How far an import job is; at most four a second for each job. */
export interface ImportProgress {
  /** The job the import was started as. */
  jobId: string;
  stage: ImportStage;
  /** How much of the stage is done, 0 to 1; null when it cannot be told (waiting, indexing). */
  ratio: number | null;
  /** About how long the stage still takes, ms; null before it can be told. */
  remainingMs: number | null;
}

/**
 * How an import job ended: the file it added to the library, or why it did not (`CANCELLED` for
 * a job the user cancelled). `speed` is how many pixels a second this computer converted at the
 * balanced quality, when the job converted the file and ran long enough to tell (the page keeps it
 * for the next estimate); null otherwise.
 */
export type ImportDone =
  | { jobId: string; asset: AssetInfo; error: null; speed: number | null }
  | { jobId: string; asset: null; error: IpcError; speed: null };

export interface MediaEvents {
  /** An import job moved on. */
  'media.importProgress': ImportProgress;
  /** An import job ended. */
  'media.importDone': ImportDone;
}

/** The names of {@link MediaEvents}; `IPC_EVENTS` includes them. */
export const MEDIA_IPC_EVENTS = [
  'media.importProgress',
  'media.importDone',
] as const satisfies readonly (keyof MediaEvents)[];

export interface MediaChannels {
  /**
   * Keeps the peaks of window `window` of sound track `stream` of the library file `key`
   * (`PEAKS_PER_WINDOW` of them). BAD_REQUEST for a window the track does not have or peaks of
   * another length; NOT_FOUND when the file or track is not there.
   */
  'media.savePeaks': {
    request: { key: string; stream: number; window: number; peaks: Float32Array };
    response: null;
  };
}

/** The names of {@link MediaChannels}; `IPC_CHANNELS` includes them. */
export const MEDIA_IPC_CHANNELS = [
  'media.savePeaks',
] as const satisfies readonly (keyof MediaChannels)[];
