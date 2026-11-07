/**
 * The library's asset folder over IPC: the files (pictures and videos) of the elements the
 * user adds to a video, each kept once under the SHA-256 of its content and named by that hash
 * everywhere (layouts, export jobs, layout presets). The page reads a file as
 * `ord://asset/<sha256>`; it never sends or receives a path: a file is added through the main
 * process's open dialog, which reads and checks it itself.
 */

import type { EmptyRequest } from './api.ts';
import type { AssetRef, AssetType } from './asset-refs.ts';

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
}

export interface AssetChannels {
  /** Every file of the asset folder, by name. */
  'assets.list': { request: EmptyRequest; response: AssetInfo[] };
  /**
   * Shows the open dialog for one file of the kinds `types` (pictures: PNG, JPEG, WebP, GIF;
   * videos: MP4, WebM; sounds: MP3, Ogg, WAV, FLAC) and adds the file chosen to the asset folder once it passed the checks (its
   * kind by its first bytes, its structure or container, the size limits); a file already there
   * is kept as it was. The file added, or null when the dialog was cancelled. UNSUPPORTED_TYPE
   * (with what is wrong) for a file that is not of those kinds, is damaged (a video of a codec
   * not taken among them, a sound file without sound) or is beyond the limits (a sound: 200 MB,
   * 60 minutes).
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
}

/** The names of {@link AssetChannels}; `IPC_CHANNELS` includes them. */
export const ASSET_IPC_CHANNELS = [
  'assets.list',
  'dialog.pickAsset',
  'assets.removeUnused',
  'assets.unusedSize',
] as const satisfies readonly (keyof AssetChannels)[];
