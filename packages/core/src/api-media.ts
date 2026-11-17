/**
 * The channels and events of the media files of the library over IPC: the page saves the
 * waveform peaks of a window of a sound track it decoded (`media.savePeaks`), which the main
 * process keeps in the cache folder and serves back as `ord://media-peaks/<key>/<track>`, so that
 * a project opened again shows the waveform without decoding the sound again; and the import
 * jobs (copying, converting or linking a file into the library) report their progress and end as
 * events.
 */

import type { AssetInfo, BeatmapVideoOrigin } from './api-assets.ts';
import type { EmptyRequest, IpcError } from './api.ts';
import type { ConvertQuality, LinkMode, MediaInspection, SoundChoice } from './media/inspection.ts';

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
 * a job the user cancelled).
 */
export type ImportDone =
  | { jobId: string; asset: AssetInfo; error: null }
  | { jobId: string; asset: null; error: IpcError };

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

/**
 * What the main process needs of the user's settings to judge a file (the page keeps the settings
 * and sends them with the request): where the choice of copying or linking changes, the default
 * sound tracks and quality.
 */
export interface MediaJudgePrefs {
  /** Which files are linked by default instead of copied. */
  linkMode: LinkMode;
  sounds: 'each' | 'first' | 'mixed' | 'none';
  quality: ConvertQuality;
}

/** One file of `media.import`: the token of the file the user chose, and what to do with it. */
export interface MediaImportItem {
  token: string;
  /** Copy the file into the library, or link to it where it is (only a file that is read as it is can be linked). */
  store: 'copy' | 'link';
  /** What a conversion does, when the file has to be converted; a file read as it is ignores them. */
  quality: ConvertQuality;
  size: 'full' | 'half';
  /** Which sound tracks of the file to bring (the file keeps them all; the choice is kept with the file). */
  sounds: SoundChoice;
  /** Marks the file as a beatmap's video (the Media tab lists it in its own section, under this title). */
  beatmapVideo?: BeatmapVideoOrigin;
}

/** The state of a linked file: its original is where it was, is not there, or is not the file that was linked. */
export type LinkState = 'ok' | 'offline' | 'changed';

/** What `media.status` tells of one file of the library. */
export interface MediaStatus {
  key: string;
  /** Always `ok` for a file the library holds; for a linked file see {@link LinkState}. */
  state: LinkState;
  /** A sentence for the user (why it is offline or changed); null when `ok`. */
  note: string | null;
  /** Where the original was (a linked file; shown, never sent back); null for a file the library holds. */
  displayPath: string | null;
  /** Whether the media index of the file is made (a linked file's is made while it is linked). */
  indexed: boolean;
  /**
   * What the file holds, as the library knows it: it changes when a linked file is relinked or its
   * change is accepted, so that what was worked out from the old content (a mix's loudness) is not
   * taken for the new one. Null for a file the library holds, whose key is its content.
   */
  version: string | null;
}

/** A file a linked file that is not where it was linked may now be (see `media.relinkCandidates`). */
export interface RelinkCandidate {
  /** Names the file in `media.relink`; never a path. */
  token: string;
  /** Where the file is, for showing. */
  displayPath: string;
  /** Its size and fingerprint are those of the linked file: it is the same file. */
  same: boolean;
  /** A sentence: "This is the same file." or "This looks like another file." */
  note: string;
}

export interface MediaChannels {
  /**
   * Shows the open dialog for media files (`multiple` for several) and tells what importing
   * each would do: one inspection per file, in the order chosen; empty when the dialog was
   * cancelled. The file of each is named by the inspection's token from then on.
   */
  'dialog.pickMedia': {
    request: { multiple: boolean; prefs: MediaJudgePrefs };
    response: MediaInspection[];
  };
  /**
   * Tells what importing each file dropped on the page would do, by the paths the preload read
   * from them (only `OrdBridge.dropMediaFiles` calls it), at most 64: one inspection per path, in
   * order, each file named by its token from then on (the tokens are the ones `library.import`
   * takes too, so a replay or beatmap in the drop can be passed on to the library). A path that
   * is not a local file (a network share) or cannot be read gives an inspection that is
   * `refused`, with no token, and the others are inspected as usual.
   */
  'media.dropFiles': {
    request: { paths: string[]; prefs: MediaJudgePrefs };
    response: MediaInspection[];
  };
  /**
   * What importing a file of a beatmap set would do (its video, from the `ord://` URL of the set's
   * file): like `media.inspect` for a file the user chose, answered with a token that
   * `media.import` takes. The file is only read, wherever the set lives (the osu! folders are
   * never written; a converted file goes to the library). NOT_FOUND when the set has no such
   * file, BAD_REQUEST for a URL that is not a file of a beatmap set.
   */
  'media.inspectSetFile': {
    request: { url: string; prefs: MediaJudgePrefs };
    response: MediaInspection;
  };
  /**
   * Inspects the files the tokens name again (with other settings, or after the user installed
   * ffmpeg); NOT_FOUND for a token the main process does not know (any more).
   */
  'media.inspect': {
    request: { tokens: string[]; prefs: MediaJudgePrefs };
    response: MediaInspection[];
  };
  /**
   * Starts importing the files the tokens name, one job each, and answers at once; progress and
   * the end come as `media.importProgress` and `media.importDone` events. NOT_FOUND for a token
   * not known, LIBRARY_MOVING while the library moves. A link to a file that has to be converted
   * or is on a network share (BAD_REQUEST) or is still being written (IN_USE) ends its job with
   * that error.
   */
  'media.import': {
    request: { items: MediaImportItem[] };
    response: { jobs: { token: string; jobId: string }[] };
  };
  /** Cancels the import job `jobId`; nothing when it has ended. */
  'media.cancelImport': { request: { jobId: string }; response: null };
  /** How many import jobs the main process is running now (waiting or under way): what closing the application would cancel. */
  'media.importCount': { request: EmptyRequest; response: { count: number } };
  /** The state of the files `keys` (a library key: a SHA-256 or a link key). */
  'media.status': { request: { keys: string[] }; response: MediaStatus[] };
  /**
   * Where the linked file `key` that is not where it was linked may be now: the same path on
   * another drive letter or mount point, and the same name in a folder already relinked to in this
   * session; each compared with it. NOT_FOUND for a key that is not linked here.
   */
  'media.relinkCandidates': { request: { key: string }; response: RelinkCandidate[] };
  /**
   * Shows the open dialog for a file to relink the linked file `key` to; the file chosen compared
   * with it, or null when the dialog was cancelled.
   */
  'dialog.pickRelink': { request: { key: string }; response: RelinkCandidate | null };
  /**
   * Points the linked file `key` at the file the candidate `token` names (one of
   * `media.relinkCandidates` or `dialog.pickRelink` for this key; NOT_FOUND for another), whatever
   * its content: the user decided. The key stays, so no project changes. UNSUPPORTED_TYPE for a
   * file that has to be converted, BAD_REQUEST for a file of another kind.
   */
  'media.relink': { request: { key: string; token: string }; response: MediaStatus };
  /** Takes the changed file at its place as the linked file `key` ("Use the changed file"): registered again, indexed again, clips keep their in-points. */
  'media.acceptChange': { request: { key: string }; response: MediaStatus };
  /** Forgets the link `key`; the original is never touched. */
  'media.removeLink': { request: { key: string }; response: null };
  /**
   * Starts copying the original of the linked file `key` into the library ("Copy into library");
   * the key stays and reads the copy from then on. BAD_REQUEST when the original is not there as it
   * was linked, or a copy is made already. Progress and the end come as the events of imports.
   */
  'media.copyLinked': { request: { key: string }; response: { jobId: string } };
  /** Shows the file `key` in the system's file manager: the original of a linked file, or the library's copy. */
  'media.showFile': { request: { key: string }; response: null };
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
  'dialog.pickMedia',
  'media.dropFiles',
  'media.inspect',
  'media.inspectSetFile',
  'media.import',
  'media.cancelImport',
  'media.status',
  'media.importCount',
  'media.relinkCandidates',
  'dialog.pickRelink',
  'media.relink',
  'media.acceptChange',
  'media.removeLink',
  'media.copyLinked',
  'media.showFile',
  'media.savePeaks',
] as const satisfies readonly (keyof MediaChannels)[];
