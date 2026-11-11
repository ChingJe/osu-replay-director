/**
 * The library's asset folder over IPC: the files (pictures and videos) of the elements the
 * user adds to a video, each kept once under the SHA-256 of its content and named by that hash
 * everywhere (layouts, export jobs, layout presets). The page reads a file as
 * `ord://asset/<sha256>`; it never sends or receives a path: a file is added through the main
 * process's open dialog, which reads and checks it itself.
 */

import type { EmptyRequest } from './api.ts';
import type { AssetRef, AssetType } from './asset-refs.ts';
import type { SoundChoice } from './media/inspection.ts';

/** A file of the asset folder. */
export interface AssetInfo extends AssetRef {
  /** Its size, bytes. */
  bytes: number;
  /**
   * How long it plays, ms: a video, a sound, or an animated picture that plays a number of
   * times. Null for a picture that stays (a still, or an animation that loops for ever) and for
   * a sound whose header does not tell (the page measures it by decoding).
   */
  durationMs: number | null;
  /** The file is not in the library: the library points to it where it is (`ord://asset/link-…`); see `media.status`. */
  linked?: true;
  /** A linked file the library also holds a copy of (the library reads the copy). */
  copied?: true;
  /** What converting made this file from, e.g. `HEVC HDR MOV → H.264 SDR MP4`; absent for a file kept as it was. */
  converted?: string;
  /** The sound tracks chosen when the file was imported; absent when none was recorded. */
  sounds?: SoundChoice;
}

/** Who uses a file of the asset folder besides the page that asks (see `assets.usage`). */
export interface AssetUsage {
  sha256: string;
  /** The projects whose files name it, the most recently changed first. */
  projects: { id: string; name: string; title: string }[];
  /** The layout presets whose files name it, by name. */
  layoutPresets: { id: string; name: string }[];
  /** How many jobs of the export queue that are not finished name it. */
  queuedJobs: number;
  /**
   * How many files that cannot be listed by name name it: a project file or layout preset file
   * that cannot be read as one (damaged, or made by another version), and the settings.
   */
  unreadable: number;
}

export interface AssetChannels {
  /** Every file of the asset folder, by name. */
  'assets.list': { request: EmptyRequest; response: AssetInfo[] };
  /**
   * Shows the open dialog for one file of the kinds `types` (pictures: PNG, JPEG, WebP, GIF;
   * videos: MP4, MOV, WebM, Matroska; sounds: MP3, Ogg, WAV, FLAC, M4A) and adds the file chosen
   * to the asset folder once it passed the checks (its kind by its first bytes and, for a
   * movie or M4A, its tracks; its structure or container; the limits); a file already there is
   * kept as it was. The file added, or null when the dialog was cancelled. UNSUPPORTED_TYPE
   * (with what is wrong) for a file that is not of those kinds, is damaged, would have to be
   * converted to be used (a video of a codec not read as it is, HDR, a sound file without
   * sound) or is beyond the limits (a plain sound file: 60 minutes).
   */
  'dialog.pickAsset': { request: { types: AssetType[] }; response: AssetInfo | null };
  /**
   * Removes the files of the asset folder that nothing uses: neither `keep` (the files the page's
   * projects use) nor any layout preset of the library nor any job of the export queue. How many
   * were removed.
   */
  'assets.removeUnused': { request: { keep: string[] }; response: { removed: number } };
  /**
   * How many files `assets.removeUnused` would remove now with the same `keep`, and their bytes:
   * what the settings tell before the user removes them.
   */
  'assets.unusedSize': { request: { keep: string[] }; response: { files: number; bytes: number } };
  /**
   * Which projects, layout presets and queued export jobs name each of the files `sha256` (the
   * main process reads their files, as it does to tell which files are unused): one entry per
   * file asked for, with empty lists for a file nothing names. With `sha256` null, an entry for
   * every file something names (and none for the others).
   */
  'assets.usage': { request: { sha256: string[] | null }; response: AssetUsage[] };
  /**
   * Moves the file `sha256` of the asset folder to the system's trash; the file is restored by
   * the user from the trash, and the application finds it again where it was. NOT_FOUND when
   * the folder has no such file; IN_USE when it cannot be moved (an export is reading it, or
   * another program holds it open), in which case it stays.
   */
  'assets.trash': { request: { sha256: string }; response: null };
}

/** The names of {@link AssetChannels}; `IPC_CHANNELS` includes them. */
export const ASSET_IPC_CHANNELS = [
  'assets.list',
  'dialog.pickAsset',
  'assets.removeUnused',
  'assets.unusedSize',
  'assets.usage',
  'assets.trash',
] as const satisfies readonly (keyof AssetChannels)[];
