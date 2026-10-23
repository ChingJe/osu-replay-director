/**
 * The contract between the renderer (`web`) and the Electron main process
 * (`desktop`): the IPC channels, their request and response payloads, and the
 * `window.ord` bridge the preload script exposes.
 *
 * Rules for evolving this file:
 * - New channels may be added; the request or response shape of an existing
 *   channel must not change without a major version bump.
 * - Every payload must survive the structured clone algorithm (plain data only).
 */

import type { ReplayCounts } from './replay/types.ts';
import type { AppliedMod } from './mods.ts';
import type {
  DeleteResult,
  LibraryItemKey,
  LibraryLocation,
  MoveCheck,
  MoveProgress,
} from './api-operations.ts';
import { EXPORT_IPC_CHANNELS } from './api-export.ts';
import type { ExportChannels, ExportEvents } from './api-export.ts';
import { OSU_API_IPC_CHANNELS } from './api-osu.ts';
import type { OsuApiChannels, OsuApiEvents } from './api-osu.ts';
import type {
  DifficultyPerformance,
  DifficultyPerformanceRequest,
  PerformanceProgress,
  PlayPerformance,
  PlayPerformanceRequest,
} from './api-performance.ts';
import type { RulesClient } from './types.ts';
import type { SkinIni } from './skin/skin-ini.ts';

// ---------------------------------------------------------------------------
// Library data
// ---------------------------------------------------------------------------

/**
 * A difficulty as the library lists it, for display, sorting and matching
 * replays. Imported sets and sets scanned from their files describe what the
 * `.osu` files say; sets of a local osu! stable installation take most of it
 * from stable's beatmap database (`osu!.db`), as noted per field.
 *
 * File names here may differ in case from the files on disk (stable's
 * database keeps the spelling it was given). Consumers find the files
 * through the set's manifest (`FileIndex`, case-insensitive) or a resolver
 * that checks the path; they never join these names onto a folder directly.
 */
export interface DifficultyInfo {
  /**
   * `.osu` file name inside the beatmap set folder. For a stable set, the
   * name in `osu!.db` (its case may differ from the file's).
   */
  filename: string;
  /** Difficulty name. */
  version: string;
  title: string;
  artist: string;
  /** The mapper. */
  creator: string;
  cs: number;
  ar: number;
  od: number;
  hp: number;
  /**
   * Milliseconds from time 0 to the start of the last hit object (or to the end
   * of the last object when it is a spinner). For a stable set, the total time
   * `osu!.db` gives, which stable computes in its own way.
   */
  lengthMs: number;
  objectCount: number;
  /**
   * Audio file path inside the set folder, as it actually exists there (the
   * name in the `.osu` is matched case-insensitively). Null when missing.
   * For a stable set, the name in `osu!.db` as the `.osu` gives it, not
   * checked against the folder: look it up case-insensitively.
   */
  audio: string | null;
  /**
   * `PreviewTime` of the `.osu`: where in the audio (ms) the song preview
   * starts. -1 when the beatmap does not set one.
   */
  previewTime: number;
  /**
   * Background image path inside the set folder, resolved like `audio`. Null
   * when none or missing. For a stable set described by `osu!.db` (which does
   * not name it), the name the `.osu` gives, read in the background after a
   * scan (null until then, see the `backgrounds` scan phase) and, like
   * `audio`, not checked against the folder: look it up case-insensitively.
   */
  background: string | null;
  /**
   * MD5 of the `.osu` file's bytes, lower-case hex: how replays and score
   * databases refer to a difficulty. For a stable set, the MD5 in `osu!.db`,
   * which is out of date if the file was edited outside stable.
   */
  md5: string;
  /**
   * Star rating with no mods, computed by the application with osu!'s own calculator (see
   * `pp.difficulty`), never the value osu! stored. Null until it is computed (it is computed in
   * the background after a scan or import, see the `library.ppProgress` event; the list then
   * changes) and when it cannot be (the `.osu` file is missing or unreadable). Absent from
   * older versions: treat absent like null.
   */
  starRating?: number | null;
  /**
   * The main BPM with no mods: the tempo whose beat length lasts longest up to the end of the
   * last hit object (osu!lazer's `GetMostCommonBeatLength`, which counts the first red line from
   * time 0), rounded to 2 decimals. For
   * filtering and sorting; the detail panel shows the range from the parsed `.osu`. Null when
   * unknown (no uninherited timing point); absent like null.
   */
  bpm?: number | null;
}

export interface BeatmapSetInfo {
  /** Library id, `<source>:<id>` (see {@link LibraryRef}). */
  id: string;
  title: string;
  artist: string;
  creator: string;
  /** osu!standard difficulties only. */
  difficulties: DifficultyInfo[];
  /**
   * Library ids of the same set in other sources, listed once under `id`:
   * sets whose osu!standard difficulties have exactly the same MD5s. The
   * listed id is the first source in the order imported, stable, lazer.
   * Absent when the set is in one source only.
   */
  alsoIn?: string[];
  /**
   * When the set was added, in milliseconds since 1970-01-01 UTC: osu!lazer's `DateAdded`; for
   * stable, the modification time of the set's folder in Songs (stable records no date added,
   * and the folder's time also changes when the set is edited); for an imported set, when it
   * was imported (the folder's modification time for sets imported by older versions). For a
   * set listed in several sources (`alsoIn`), the earliest of their dates. Null when unknown;
   * absent like null.
   */
  dateAdded?: number | null;
}

export interface SkinInfo {
  /** Library id, `<source>:<id>` (see {@link LibraryRef}); `builtin:<name>` for built-in skins. */
  id: string;
  name: string;
  author: string;
  /** True for the skins that ship with the application. */
  builtin: boolean;
  /**
   * True for the skins of a local osu! installation, which the application
   * only reads and never changes or deletes. Absent for the others.
   */
  readOnly?: boolean;
  /** Never set: skins are not merged across sources (equal names do not mean equal files). */
  alsoIn?: string[];
}

/**
 * Maps each file's folded (Unicode NFC, then lower-cased), `/`-separated
 * relative path to its actual relative path on disk. Clients look names up here (case-insensitively)
 * instead of probing with requests, and fetch files by the actual path.
 */
export type FileIndex = Record<string, string>;

export interface BeatmapSetManifest {
  /** Library id. */
  id: string;
  files: FileIndex;
}

export interface SkinManifest {
  /** Library id. */
  id: string;
  files: FileIndex;
  ini: SkinIni;
}

/**
 * A `.osr` replay of the library (imported, or in a local osu!
 * installation): what its header says, enough to list it and match it to a
 * difficulty without reading the file again.
 */
export interface ReplayInfo {
  /**
   * Library id, `<source>:<id>` (see {@link LibraryRef}). The id after the
   * source is the start of the SHA-256 of the file in every source, so the
   * same replay has the same id everywhere.
   */
  id: string;
  /**
   * Library ids of the same replay (the same file contents) in other
   * sources, listed once under `id` (the first source in the order imported,
   * stable, lazer). Absent when the replay is in one source only.
   */
  alsoIn?: string[];
  /**
   * Name of the file the replay was imported from (no folders), for display;
   * the stored file's name (`<id>.osr`) if the library lost its index.
   */
  fileName: string;
  /** MD5 of the beatmap's `.osu` file, lower-case hex; compare with `DifficultyInfo.md5`. */
  beatmapMd5: string | null;
  playerName: string | null;
  /** Which client recorded it. */
  client: RulesClient;
  /** The game version: stable's build date (`YYYYMMDD`), or 30000000 and above for lazer. */
  version: number;
  /** The mods of the play; a stable replay's include `CL` (Classic), as lazer marks them. */
  mods: AppliedMod[];
  /** When the play was set, in milliseconds since 1970-01-01 UTC. */
  timestamp: number;
  counts: ReplayCounts;
  /** Total score as the client shows it. */
  score: number;
  maxCombo: number;
  /** The play has no miss and no slider break (the header's "perfect" flag). */
  perfect: boolean;
  /**
   * The grade osu!lazer gave the play, from the score data a lazer replay file carries; `F`
   * for a failed play. Absent for stable replays (the renderer computes their grade from
   * `counts` and the mods, by stable's rules) and for lazer files without it.
   */
  rank?: ReplayRank;
  /**
   * Accuracy (0–1) by osu!lazer's formula, from the full judgement statistics a lazer replay
   * file carries (slider ticks and ends count). Absent for stable replays and lazer files
   * without the statistics; the renderer then computes it from `counts`.
   */
  accuracy?: number;
  /**
   * Star rating of the beatmap under the replay's mods, computed like
   * `DifficultyInfo.starRating`. Null until computed and when the beatmap is not in the
   * library; absent like null. Filled in when listing, not stored with the replay.
   */
  starRating?: number | null;
  /**
   * pp of the play by osu!'s current formula, from what the file says: for a stable replay the
   * header's counts and total score (mapped as `ScoreStatistics` describes), for a lazer replay
   * the statistics in its file. Null like `starRating`, and for a play that ended early (`rank`
   * is `F`, or the header judges fewer objects than the beatmap has): osu! gives failed plays no
   * pp. Not what the play was given when it was set (the formula changes over time), and it can
   * differ from the player's `pp.play`, which counts with our judging engine.
   */
  pp?: number | null;
  /**
   * The osu! website's score id the replay was downloaded for (`osuApi.downloadReplay`, a
   * pasted score link): the library marks it as downloaded. Absent for every other replay.
   */
  apiScoreId?: number;
}

/** osu!lazer's grades (`ScoreRank`): XH and SH are the silver SS and S (with HD or FL); F is a failed play. */
export type ReplayRank = 'XH' | 'X' | 'SH' | 'S' | 'A' | 'B' | 'C' | 'D' | 'F';

export type ImportKind = 'beatmapset' | 'skin' | 'replay';

// ---------------------------------------------------------------------------
// Library ids and ord:// URLs
// ---------------------------------------------------------------------------

/**
 * Where a library item comes from: imported into the app's own library,
 * shipped with the app, or read (never written) from a local osu! stable or
 * osu!lazer installation.
 */
/**
 * True for an MD5 digest as the library stores and compares them: 32
 * lower-case hexadecimal digits (`DifficultyInfo.md5`, `ReplayInfo.beatmapMd5`).
 */
export function isMd5Hex(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{32}$/.test(value);
}

export const LIBRARY_SOURCES = ['imported', 'builtin', 'stable', 'lazer'] as const;
export type LibrarySource = (typeof LIBRARY_SOURCES)[number];

/** The kinds of library items stored as folders: beatmap sets and skins. */
export type LibraryFolderKind = 'songs' | 'skins';

/** The kinds of library items: beatmap sets, skins and replays. */
export type LibraryKind = LibraryFolderKind | 'replays';

/**
 * A library item: its source and its id within that source (for imported and
 * built-in items, the name of its folder). Written as a single string, the
 * library id, in the form `<source>:<id>` (see {@link formatLibraryId}); that
 * string is what `BeatmapSetInfo.id` and `SkinInfo.id` hold.
 */
export interface LibraryRef {
  source: LibrarySource;
  id: string;
}

/** A library item together with the kind of folder it lives in; what an `ord://` URL names. */
export interface LibraryItemRef extends LibraryRef {
  kind: LibraryFolderKind;
}

/** The library id of `ref`: `<source>:<id>`, for example `imported:My Song` or `builtin:clean`. */
export function formatLibraryId(ref: LibraryRef): string {
  return `${ref.source}:${ref.id}`;
}

/**
 * Splits a library id into source and id. The id is everything after the
 * first `:` and must not be empty. Null for anything else, including ids
 * without a known source prefix.
 */
export function parseLibraryId(value: string): LibraryRef | null {
  const colon = value.indexOf(':');
  if (colon <= 0 || colon === value.length - 1) return null;
  const source = value.slice(0, colon);
  if (!(LIBRARY_SOURCES as readonly string[]).includes(source)) return null;
  return { source: source as LibrarySource, id: value.slice(colon + 1) };
}

/** The library id of the built-in skin stored in the folder `name`: `builtin:<name>`. */
export function builtinSkinId(name: string): string {
  return formatLibraryId({ source: 'builtin', id: name });
}

/**
 * The built-in skin (Clean) used when the user has chosen none, and the one
 * that fills in whatever another skin lacks.
 */
export const DEFAULT_SKIN_ID = builtinSkinId('clean');

/**
 * The `ord://` URL of a file inside a library item:
 * `ord://<source>/<kind>/<id>/<path>`, for example
 * `ord://imported/songs/My%20Song/audio.mp3` or
 * `ord://builtin/skins/clean/hitcircle%402x.png`.
 *
 * The item is given either as a {@link LibraryItemRef} or as its kind and
 * library id (`<source>:<id>`); a library id without a known source throws.
 * `relativePath` is `/`-separated, as in a {@link FileIndex} value. The id and
 * every path segment are percent-encoded on their own, so names with spaces,
 * `#`, `%` or non-ASCII text stay intact.
 */
export function ordUrl(ref: LibraryItemRef, relativePath: string): string;
export function ordUrl(kind: LibraryFolderKind, libraryId: string, relativePath: string): string;
export function ordUrl(
  refOrKind: LibraryItemRef | LibraryFolderKind,
  pathOrId: string,
  relativePath?: string,
): string {
  let ref: LibraryItemRef;
  let filePath: string;
  if (typeof refOrKind === 'string') {
    const parsed = parseLibraryId(pathOrId);
    if (parsed === null) throw new Error(`Not a library id: ${JSON.stringify(pathOrId)}`);
    ref = { ...parsed, kind: refOrKind };
    filePath = relativePath ?? '';
  } else {
    ref = refOrKind;
    filePath = pathOrId;
  }
  const encodedPath = filePath.split('/').map(encodeURIComponent).join('/');
  return `ord://${ref.source}/${ref.kind}/${encodeURIComponent(ref.id)}/${encodedPath}`;
}

/**
 * The `ord://` URL of a replay's `.osr` file: `ord://<source>/replays/<id>.osr`.
 * Throws for a library id without a known source.
 */
export function replayUrl(libraryId: string): string {
  const ref = parseLibraryId(libraryId);
  if (ref === null) throw new Error(`Not a library id: ${JSON.stringify(libraryId)}`);
  return `ord://${ref.source}/replays/${encodeURIComponent(`${ref.id}.osr`)}`;
}

/**
 * What an import did to the library: added a new item, replaced one with different
 * contents, or found the same contents already there.
 */
export type ImportChange = 'added' | 'updated' | 'unchanged';

/** Outcome of importing one path given to `library.import`; `id` is the new item's library id. */
export type ImportResult =
  | { path: string; ok: true; type: ImportKind; id: string; change: ImportChange }
  | { path: string; ok: false; error: IpcError };

export interface AppInfo {
  version: string;
  platform: string;
  /** The library folder (see the README for the per-platform default). */
  dataDir: string;
}

// ---------------------------------------------------------------------------
// Local osu! installations
// ---------------------------------------------------------------------------

/** The local osu! installations the library reads (and never writes). */
export const LOCAL_SOURCES = ['stable', 'lazer'] as const;
export type LocalSource = (typeof LOCAL_SOURCES)[number];

/**
 * The folders `shell.openFolder` opens by name: the app's cache folder, or the folder of a
 * local osu! installation. The main process knows each path; the page never sends one.
 */
export const OPENABLE_FOLDERS = ['cache', ...LOCAL_SOURCES] as const;
export type OpenableFolder = (typeof OPENABLE_FOLDERS)[number];

/** Whether `value` names one of the local installations (`LOCAL_SOURCES`). */
export function isLocalSource(value: unknown): value is LocalSource {
  return (LOCAL_SOURCES as readonly unknown[]).includes(value);
}

/** How an installation is found: detected, a folder the user picked, or not read at all. */
export type LocalSourceMode = 'auto' | 'manual' | 'off';

/** Why an installation's items are incomplete or out of date. */
export type LocalSourceProblem =
  /** A file was locked or being written; it is tried again on the next check. */
  | 'busy'
  /** The helper program that reads osu!lazer's database is missing or does not start (lazer only). */
  | 'helperMissing'
  /** osu!lazer's database is newer than this version of the application can read. */
  | 'schemaUnsupported'
  /** stable's `osu!.db` could not be parsed (reported only when no fallback was possible). */
  | 'formatUnsupported'
  /** stable's Songs folder is not where expected; the user should pick it. */
  | 'songsMissing'
  /**
   * The folder overlaps the application's cache folder (one is inside the
   * other), so it is not read; the user should pick another.
   */
  | 'overlapsCache'
  /** Another error; the log has the details. */
  | 'unreadable';

export interface LocalSourceStatus {
  source: LocalSource;
  mode: LocalSourceMode;
  /**
   * The folder read (a path on the user's own computer, shown to them); null
   * when none was found.
   */
  path: string | null;
  /** stable's Songs folder when the user picked one other than `<path>/Songs`. */
  songsPath?: string | null;
  state:
    /** No installation was found, or the folder the user picked is not one. */
    | 'notFound'
    | 'off'
    /** Being read; the items listed are those of the cache, if any. */
    | 'scanning'
    | 'ready'
    /** The last read failed (see `problem`); the items listed are those of the cache. */
    | 'stale'
    /** The last read failed and there is nothing to list. */
    | 'error';
  problem?: LocalSourceProblem;
  /** When the installation was last read successfully (ms since 1970-01-01 UTC); null if never. */
  scannedAt: number | null;
  counts: { beatmapSets: number; skins: number; replays: number };
}

/** The steps of reading an installation; `done` and `total` count each step's own units. */
export type ScanPhase =
  | 'detect'
  /** Reading stable's `osu!.db`. */
  | 'osuDb'
  /** Scanning stable's beatmap folders that `osu!.db` does not list (units: folders). */
  | 'songs'
  | 'skins'
  /** Reading replay headers (units: files). */
  | 'replays'
  /** Copying osu!lazer's database. */
  | 'lazerCopy'
  /** The helper reading the copy (units: as the helper reports them). */
  | 'lazerRead'
  /**
   * Reading the background image's names from the `.osu` files of stable's difficulties that
   * `osu!.db` describes (units: files; only those not read before). The sets are listed
   * already and get their backgrounds as they are read.
   */
  | 'backgrounds';

// ---------------------------------------------------------------------------
// Errors and results
// ---------------------------------------------------------------------------

export const API_ERROR_CODES = [
  'UNSUPPORTED_TYPE',
  'INVALID_NAME',
  'INVALID_ARCHIVE',
  'UNSAFE_PATH',
  'ARCHIVE_TOO_LARGE',
  'TOO_MANY_FILES',
  'NO_STANDARD_DIFFICULTY',
  /** The file is not a readable osu!standard replay. */
  'INVALID_REPLAY',
  /** A single file (not an archive) is larger than the importer accepts. */
  'FILE_TOO_LARGE',
  'NOT_FOUND',
  /** A file or folder is locked by another program (common on Windows); retrying later may work. */
  'IN_USE',
  /**
   * The local osu! installation an item belongs to cannot be read right now
   * (for example osu!lazer's items while the helper program is missing).
   */
  'SOURCE_UNAVAILABLE',
  'BAD_REQUEST',
  'INTERNAL',
  /** Asked to delete or change an item of a local osu! installation or a built-in skin. */
  'READ_ONLY',
  /** The folder to move the library to is not empty. */
  'TARGET_NOT_EMPTY',
  /** The drive to move the library to has too little free space. */
  'NO_SPACE',
  /** The library is being moved; try again when the move has ended. */
  'LIBRARY_MOVING',
  /** A library move failed in a way that leaves the library unusable until the app restarts. */
  'RESTART_REQUIRED',
  /**
   * The old folder of an earlier library move could not all be removed yet; the library is not
   * moved again until it is gone (the next start tries again, or the user deletes it).
   */
  'OLD_LIBRARY_LEFT',
  /** The helper program that computes star ratings and pp is missing or does not work. */
  'HELPER_UNAVAILABLE',
  /** The osu! API is not set up (no client id and secret stored). */
  'API_NOT_CONFIGURED',
  /** The osu! website refused the client id and secret (or the token they gave). */
  'API_UNAUTHORIZED',
  /** The osu! website could not be reached. */
  'API_UNREACHABLE',
  /** The request would have waited too long for the rate limit, or the website answered 429. */
  'API_RATE_LIMITED',
  /** The osu! website answered with an error other than the above. */
  'API_ERROR',
  /** The score has no replay on the osu! website. */
  'REPLAY_UNAVAILABLE',
  /** The system offers no keychain to keep the osu! API secret in. */
  'KEYCHAIN_UNAVAILABLE',
  /** No working ffmpeg was found (or the chosen file is not one). */
  'FFMPEG_UNAVAILABLE',
  /** The chosen encoder does not work here (a codec the system lacks, a missing GPU encoder). */
  'ENCODER_UNAVAILABLE',
  /** The export job was cancelled. */
  'CANCELLED',
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export interface IpcError {
  code: ApiErrorCode;
  /** Human-readable; never contains absolute file system paths. */
  message: string;
}

export type IpcResult<T> = { ok: true; value: T } | { ok: false; error: IpcError };

// ---------------------------------------------------------------------------
// Channels
// ---------------------------------------------------------------------------

/** A request that carries no parameters. */
export type EmptyRequest = Record<string, never>;

/**
 * Every channel. The channels of milestone 2 are declared next to their payloads:
 * `ExportChannels` (`api-export.ts`) and `OsuApiChannels` (`api-osu.ts`).
 */
export interface IpcContract extends ExportChannels, OsuApiChannels {
  'app.info': { request: EmptyRequest; response: AppInfo };
  'library.listBeatmapSets': { request: EmptyRequest; response: BeatmapSetInfo[] };
  /** Includes the built-in skins (`builtin: true`). */
  'library.listSkins': { request: EmptyRequest; response: SkinInfo[] };
  /** `id` is a library id; one without a known source prefix is a bad request. */
  'library.beatmapSetManifest': { request: { id: string }; response: BeatmapSetManifest };
  /** Works for built-in skins as well. `id` is a library id, as for beatmap sets. */
  'library.skinManifest': { request: { id: string }; response: SkinManifest };
  /**
   * The replays of every source, newest first, each listed once (see
   * `ReplayInfo.alsoIn`); only those of one difficulty when `beatmapMd5`
   * (lower-case hex) is given.
   */
  'library.listReplays': { request: { beatmapMd5?: string }; response: ReplayInfo[] };
  /** One result per given path, in the same order. */
  'library.import': { request: { paths: string[] }; response: ImportResult[] };
  /** The paths the user picked; an empty array when the dialog was cancelled. */
  'dialog.openImportFiles': { request: EmptyRequest; response: string[] };
  /** The state of both local osu! installations (stable first). */
  'sources.status': { request: EmptyRequest; response: LocalSourceStatus[] };
  /**
   * Changes the settings of one local installation, then scans it again
   * (cancelling a scan in progress). `path` and `songsPath` are only used,
   * and `path` is required, when `mode` is `manual`; both must be absolute.
   * `songsPath` is for stable only.
   */
  'sources.configure': {
    request: {
      source: LocalSource;
      mode: LocalSourceMode;
      path?: string;
      songsPath?: string | null;
    };
    response: LocalSourceStatus;
  };
  /**
   * Reads the given installations again (both when `sources` is absent, after the library's
   * own folder, with `library.changed` for what changed), ignoring what the cache says is
   * unchanged. An installation already being read this way is not started again; a lighter
   * check in progress is cancelled and replaced. Answers at once with the states; progress
   * and the end come as events.
   */
  'sources.rescan': { request: { sources?: LocalSource[] }; response: LocalSourceStatus[] };
  /**
   * Checks both installations for changes cheaply (file sizes, times and
   * folder listings) and updates what changed; nothing happens for one that
   * is being read. The library screen calls it when the window gains focus
   * and every minute while it is shown.
   */
  'sources.check': { request: EmptyRequest; response: LocalSourceStatus[] };
  /** Shows a folder picker; resolves to the chosen folder, or null when cancelled. */
  'dialog.pickFolder': { request: { title: string }; response: string | null };
  /**
   * Deletes imported items (at most 1,000): beatmap sets and skins with their folders, replays
   * with their files, moved to the system's trash. One result per item, in the same order; the
   * others are deleted even when one fails. An item whose `kind` does not match it (or that does
   * not exist) fails with NOT_FOUND. Replays of a deleted beatmap set are kept (they are then
   * listed without a beatmap). Sends `library.changed` for the kinds that changed.
   */
  'library.delete': { request: { items: LibraryItemKey[] }; response: DeleteResult[] };
  /**
   * Shows an item in the system's file manager: a set's or skin's folder, a replay's file.
   * Only for imported and stable items; a lazer item (its files have hashed names) or a
   * built-in skin fails with BAD_REQUEST, and a `kind` that does not match the item (or an item
   * that does not exist) with NOT_FOUND. The path is never sent to the renderer.
   */
  'shell.showItem': { request: LibraryItemKey; response: null };
  /** Opens the library folder in the system's file manager. */
  'shell.openLibraryFolder': { request: EmptyRequest; response: null };
  /**
   * Opens a folder the main process knows by name in the system's file manager: the app's cache
   * folder, or the folder of the stable or lazer installation read. NOT_FOUND when that
   * installation has no folder, or the folder does not exist.
   */
  'shell.openFolder': { request: { folder: OpenableFolder }; response: null };
  /** Where the library is stored, and how much it holds. */
  'library.location': { request: EmptyRequest; response: LibraryLocation };
  /** Checks whether the library can move to `target` (an absolute path); changes nothing. */
  'library.checkMove': { request: { target: string }; response: MoveCheck };
  /**
   * Moves the library to `target` (an absolute path to an empty or new folder): copies and
   * verifies every file, switches to the new folder, then removes the old files. On any failure
   * the copy is removed and the library stays where it was. Answers when done; progress comes as
   * `library.moveProgress` events. The cache folder is separate and does not move.
   *
   * Before calling, the renderer leaves the player and stops its own work on library files
   * (song previews, thumbnail decoding, `ord://` loads); the main process does not stop them.
   *
   * Fails with the code of the first problem `library.checkMove` would report
   * (`TARGET_NOT_EMPTY`, `NO_SPACE`, otherwise BAD_REQUEST), with `IN_USE` when a file is locked
   * (by another program, or a page still reading it; nothing has moved then), and with
   * `LIBRARY_MOVING` when a move is already running. While it runs, these channels fail with
   * `LIBRARY_MOVING`: `library.listBeatmapSets`, `library.listSkins`,
   * `library.beatmapSetManifest`, `library.skinManifest`, `library.listReplays`,
   * `library.import`, `library.delete`, `shell.showItem`, `shell.openLibraryFolder`,
   * `library.move`, `library.resetLocation`, `pp.difficulty` and `pp.play`; `ord://` requests
   * for imported files fail. The others (`app.info`, `dialog.*`, `sources.*`,
   * `library.location`, `library.checkMove`) answer as usual.
   */
  'library.move': { request: { target: string }; response: LibraryLocation };
  /** Moves the library back to the default folder, like `library.move`; nothing when it is there. */
  'library.resetLocation': { request: EmptyRequest; response: LibraryLocation };
  /**
   * Star rating, SS pp, strain graph and the build-up of the star rating of a difficulty under
   * some mods. NOT_FOUND for a set or MD5 not in the library; HELPER_UNAVAILABLE.
   */
  'pp.difficulty': { request: DifficultyPerformanceRequest; response: DifficultyPerformance };
  /** pp over time of a play given as judgement snapshots, with its final and FC pp; errors as `pp.difficulty`. */
  'pp.play': { request: PlayPerformanceRequest; response: PlayPerformance };
}

export type IpcChannel = keyof IpcContract;
export type IpcRequest<C extends IpcChannel> = IpcContract[C]['request'];
export type IpcResponse<C extends IpcChannel> = IpcContract[C]['response'];

/** Every channel of {@link IpcContract}; the compiler checks the list is complete. */
export const IPC_CHANNELS = [
  'app.info',
  'library.listBeatmapSets',
  'library.listSkins',
  'library.beatmapSetManifest',
  'library.skinManifest',
  'library.listReplays',
  'library.import',
  'dialog.openImportFiles',
  'sources.status',
  'sources.configure',
  'sources.rescan',
  'sources.check',
  'dialog.pickFolder',
  'library.delete',
  'shell.showItem',
  'shell.openLibraryFolder',
  'shell.openFolder',
  'library.location',
  'library.checkMove',
  'library.move',
  'library.resetLocation',
  'pp.difficulty',
  'pp.play',
  ...EXPORT_IPC_CHANNELS,
  ...OSU_API_IPC_CHANNELS,
] as const satisfies readonly IpcChannel[];

// Fails to compile when a channel is added to IpcContract but not to IPC_CHANNELS.
type MissingChannels = Exclude<IpcChannel, (typeof IPC_CHANNELS)[number]>;
const allChannelsListed: [MissingChannels] extends [never] ? true : false = true;
void allChannelsListed;

export function isIpcChannel(value: unknown): value is IpcChannel {
  return typeof value === 'string' && (IPC_CHANNELS as readonly string[]).includes(value);
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

/**
 * Events the main process sends to the page, with their payloads. Like
 * channels, events may be added but an existing payload must not change.
 */
export interface IpcEvents extends ExportEvents, OsuApiEvents {
  /** Items were added to, replaced in or removed from the library; lists of these kinds are stale. */
  'library.changed': { kinds: LibraryKind[] };
  /** Progress of reading a local installation; at most every 100 ms per source. */
  'library.scanProgress': { source: LocalSource; phase: ScanPhase; done: number; total: number };
  /** The state of a local installation changed (a scan started, ended or failed; new settings). */
  'sources.changed': { statuses: LocalSourceStatus[] };
  /** Progress of `library.move` or `library.resetLocation`. */
  'library.moveProgress': MoveProgress;
  /** Progress of computing the library's star ratings and pp in the background. */
  'library.ppProgress': PerformanceProgress;
}

export type IpcEventName = keyof IpcEvents;

/** Every event of {@link IpcEvents}; the compiler checks the list is complete. */
export const IPC_EVENTS = [
  'library.changed',
  'library.scanProgress',
  'sources.changed',
  'library.moveProgress',
  'library.ppProgress',
  'export.changed',
  'export.progress',
  'exportWorker.wake',
  'osuApi.changed',
] as const satisfies readonly IpcEventName[];

// Fails to compile when an event is added to IpcEvents but not to IPC_EVENTS.
type MissingEvents = Exclude<IpcEventName, (typeof IPC_EVENTS)[number]>;
const allEventsListed: [MissingEvents] extends [never] ? true : false = true;
void allEventsListed;

export function isIpcEventName(value: unknown): value is IpcEventName {
  return typeof value === 'string' && (IPC_EVENTS as readonly string[]).includes(value);
}

// ---------------------------------------------------------------------------
// Bridge
// ---------------------------------------------------------------------------

/**
 * Structural stand-in for the DOM `File` type, so this module compiles without
 * DOM typings. Any real `File` satisfies it; the preload passes it on to
 * Electron's `webUtils.getPathForFile`, which only accepts real `File` objects.
 */
export interface DomFile {
  readonly name: string;
  readonly size: number;
  readonly type: string;
  readonly lastModified: number;
}

/** The object the preload script exposes to the renderer as `window.ord`. */
export interface OrdBridge {
  invoke<C extends IpcChannel>(
    channel: C,
    request: IpcRequest<C>,
  ): Promise<IpcResult<IpcResponse<C>>>;
  /**
   * Local path of a `File` dropped into the window (Electron's
   * `webUtils.getPathForFile`); an empty string for files that do not come
   * from the file system.
   */
  pathForFile(file: DomFile): string;
  /**
   * Calls `listener` whenever the main process sends `event`, until the
   * returned function is called. Throws for an unknown event name.
   */
  on<E extends IpcEventName>(event: E, listener: (payload: IpcEvents[E]) => void): () => void;
}
