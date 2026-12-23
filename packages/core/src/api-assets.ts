/**
 * The library's asset folder over IPC: the files (pictures and videos) of the elements the
 * user adds to a video, each kept once under the SHA-256 of its content and named by that hash
 * everywhere (layouts, export jobs, layout presets). The page reads a file as
 * `ord://asset/<sha256>`; it never sends or receives a path: a file is added through the main
 * process's open dialog, which reads and checks it itself, or the page sends a picture it drew.
 */

import type { EmptyRequest } from './api.ts';
import type { AssetRef, AssetType } from './asset-refs.ts';
import type { SoundChoice } from './media/inspection.ts';

/** Where a library file was found as a beatmap's own video: the beatmap's name and the game it came from. */
export interface BeatmapVideoOrigin {
  /** `Artist - Title [Difficulty]`: what the library shows as the file's name (a linked file keeps its own name on disk). */
  title: string;
  /** Where the beatmap's set is: a local osu! installation, or the application's own library (an imported set). */
  source: 'stable' | 'lazer' | 'imported';
}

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
  /** Set when the file is a beatmap's video (linked, or converted from an old format); see {@link BeatmapVideoOrigin}. */
  beatmapVideo?: BeatmapVideoOrigin;
  /** The sound tracks chosen when the file was imported; absent when none was recorded. */
  sounds?: SoundChoice;
  /**
   * When the file was last added or put to use (ms since the epoch): a copy's last claim by a
   * project or layout preset, or the time a link was registered. Only for sorting and showing.
   */
  lastUsedMs: number;
}

/** A file somebody uses, with where in it: what the library window tells before a deletion. */
export interface AssetUser {
  id: string;
  name: string;
  /** Where the file is used (an element, a clip by its track and start), at most a few; set when asked for. */
  places?: string[];
}

/** The names of copies kept, each list absent when it would be empty. */
export interface KeptCopies {
  /** Of the export queue, in the settings folder; absent too when an export of `keptJobs` is in none. */
  exports?: string[];
  /** Of projects, in the projects folder of the library. */
  projects?: string[];
  /** Of layout presets, in the layout-presets folder of the library. */
  layoutPresets?: string[];
  /** Of the library's settings, in its folder. */
  settings?: string[];
}

/** Who uses a file of the asset folder besides the page that asks (see `assets.usage`). */
export interface AssetUsage {
  sha256: string;
  /** The projects whose files name it, the most recently changed first. */
  projects: (AssetUser & { title: string })[];
  /** The layout presets whose files name it, by name. */
  layoutPresets: AssetUser[];
  /** How many jobs of the export queue that are not finished name it. */
  queuedJobs: number;
  /** How many exports that this version cannot read name it (the queue does not show them; a file that cannot be read counts as one); absent for none. */
  keptJobs?: number;
  /** The copies kept of files this version could not use, or replaced, that name it; absent for none. */
  keptIn?: KeptCopies;
  /**
   * How many files that cannot be listed by name name it: a project file or layout preset file
   * that cannot be read as one (damaged, or made by another version), and the settings.
   */
  unreadable: number;
  /** Why other uses may be missing here (a sentence for the user); absent when none can be. */
  note?: string;
}

/** Why a file nothing uses stays when the unused files are removed. */
export interface KeptAsset {
  readonly sha256: string;
  /**
   * `recent`: it was added or last used less than a grace period ago (so that a file just
   * imported into a project not yet saved is not removed); `used`: something names it (the
   * `keep` list, a layout preset, a queued job, the thumbnail or settings, a link's copy) or its
   * age could not be read.
   */
  readonly reason: 'recent' | 'used';
  /** When it was added or last used, ms since the epoch; null unless `recent`. */
  readonly sinceMs: number | null;
  /** When it may be removed, ms since the epoch; null unless `recent`. */
  readonly untilMs: number | null;
  /** Why it cannot be told whether anything uses it (a sentence for the user); absent when it can. */
  readonly note?: string;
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
   * Adds the PNG picture `png` the page drew, shown as `name`; a file already there is kept as it
   * was. UNSUPPORTED_TYPE for bytes that are not a whole PNG or are beyond the limits.
   */
  'assets.addPicture': {
    request: { png: Uint8Array | ArrayBuffer; name: string };
    response: AssetInfo;
  };
  /**
   * Removes the files of the asset folder that nothing uses: neither `keep` (the files the page's
   * projects use) nor any layout preset of the library nor any job of the export queue. With
   * `only`, just those of the files listed by `assets.unused` that the user confirmed (a file that
   * has come into use since is kept); with null, all of them. A copy goes to the system's trash;
   * of a linked file only the registration goes.
   */
  'assets.removeUnused': {
    request: { keep: string[]; only: string[] | null };
    response: {
      /** How many went, the links included. */
      removed: number;
      /** How many of them were links; absent for none. */
      links?: number;
      /** The files that could not be moved to the trash, which stay; absent for none. */
      failed?: { sha256: string; inUse: boolean }[];
      /** The links that could not be removed; absent for none. */
      linksLeft?: string[];
      /** Those of `only` that stay as something uses them now; absent for none. */
      kept?: KeptAsset[];
    };
  };
  /**
   * The files `assets.removeUnused` would remove now with the same `keep`: what the media library
   * lists before the user confirms. `bytes` is what the library holds of it (0 for a linked file, of
   * which only the registration goes). `kept` says why each other file stays, so that the list of
   * the library and the removal judge by the same rule.
   */
  'assets.unused': {
    request: { keep: string[] };
    response: {
      files: { sha256: string; name: string; bytes: number; linked: boolean }[];
      kept: KeptAsset[];
    };
  };
  /**
   * Which projects, layout presets and queued export jobs name each of the files `sha256` (the
   * main process reads their files, as it does to tell which files are unused): one entry per
   * file asked for, with empty lists for a file nothing names. With `sha256` null, an entry for
   * every file something names (and none for the others). With `places`, each project and layout
   * preset also tells where in it the file is used (reads each of them: ask for a few files).
   */
  'assets.usage': {
    request: { sha256: string[] | null; places: boolean };
    response: AssetUsage[];
  };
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
  'assets.addPicture',
  'assets.removeUnused',
  'assets.unused',
  'assets.usage',
  'assets.trash',
] as const satisfies readonly (keyof AssetChannels)[];
