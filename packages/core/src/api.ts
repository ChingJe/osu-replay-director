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
import type { AppliedMod } from './rules/mods.ts';
import type { RulesClient } from './rules/types.ts';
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
   * when none or missing, and always null for a stable set (`osu!.db` does not
   * name it; players read it from the `.osu`).
   */
  background: string | null;
  /**
   * MD5 of the `.osu` file's bytes, lower-case hex: how replays and score
   * databases refer to a difficulty. For a stable set, the MD5 in `osu!.db`,
   * which is out of date if the file was edited outside stable.
   */
  md5: string;
}

export interface BeatmapSetInfo {
  /** Library id, `<source>:<id>` (see {@link LibraryRef}). */
  id: string;
  title: string;
  artist: string;
  creator: string;
  /** osu!standard difficulties only. */
  difficulties: DifficultyInfo[];
}

export interface SkinInfo {
  /** Library id, `<source>:<id>` (see {@link LibraryRef}); `builtin:<name>` for built-in skins. */
  id: string;
  name: string;
  author: string;
  /** True for the skins that ship with the application. */
  builtin: boolean;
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
 * An imported `.osr` replay: what its header says, enough to list it and
 * match it to a difficulty without reading the file again.
 */
export interface ReplayInfo {
  /** Library id, `<source>:<id>` (see {@link LibraryRef}). */
  id: string;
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
}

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

/** Outcome of importing one path given to `library.import`; `id` is the new item's library id. */
export type ImportResult =
  | { path: string; ok: true; type: ImportKind; id: string }
  | { path: string; ok: false; error: IpcError };

export interface AppInfo {
  version: string;
  platform: string;
  /** The library folder (see the README for the per-platform default). */
  dataDir: string;
}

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
  'BAD_REQUEST',
  'INTERNAL',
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

export interface IpcContract {
  'app.info': { request: EmptyRequest; response: AppInfo };
  'library.listBeatmapSets': { request: EmptyRequest; response: BeatmapSetInfo[] };
  /** Includes the built-in skins (`builtin: true`). */
  'library.listSkins': { request: EmptyRequest; response: SkinInfo[] };
  /** `id` is a library id; one without a known source prefix is a bad request. */
  'library.beatmapSetManifest': { request: { id: string }; response: BeatmapSetManifest };
  /** Works for built-in skins as well. `id` is a library id, as for beatmap sets. */
  'library.skinManifest': { request: { id: string }; response: SkinManifest };
  /**
   * The imported replays, newest first; only those of one difficulty when
   * `beatmapMd5` (lower-case hex) is given.
   */
  'library.listReplays': { request: { beatmapMd5?: string }; response: ReplayInfo[] };
  /** One result per given path, in the same order. */
  'library.import': { request: { paths: string[] }; response: ImportResult[] };
  /** The paths the user picked; an empty array when the dialog was cancelled. */
  'dialog.openImportFiles': { request: EmptyRequest; response: string[] };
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
export interface IpcEvents {
  /** Items were added to, replaced in or removed from the library; lists of these kinds are stale. */
  'library.changed': { kinds: LibraryKind[] };
}

export type IpcEventName = keyof IpcEvents;

/** Every event of {@link IpcEvents}; the compiler checks the list is complete. */
export const IPC_EVENTS = ['library.changed'] as const satisfies readonly IpcEventName[];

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
