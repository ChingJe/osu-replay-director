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

import type { SkinIni } from './skin/skin-ini.ts';

// ---------------------------------------------------------------------------
// Library data
// ---------------------------------------------------------------------------

export interface DifficultyInfo {
  /** `.osu` file name inside the beatmap set folder. */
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
   * of the last object when it is a spinner).
   */
  lengthMs: number;
  objectCount: number;
  /**
   * Audio file path inside the set folder, as it actually exists there (the
   * name in the `.osu` is matched case-insensitively). Null when missing.
   */
  audio: string | null;
  /**
   * `PreviewTime` of the `.osu`: where in the audio (ms) the song preview
   * starts. -1 when the beatmap does not set one.
   */
  previewTime: number;
  /** Background image path inside the set folder, resolved like `audio`. Null when none or missing. */
  background: string | null;
  /**
   * MD5 of the `.osu` file's bytes, lower-case hex: how replays and score
   * databases refer to a difficulty.
   */
  md5: string;
}

export interface BeatmapSetInfo {
  id: string;
  title: string;
  artist: string;
  creator: string;
  /** osu!standard difficulties only. */
  difficulties: DifficultyInfo[];
}

export interface SkinInfo {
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
  id: string;
  files: FileIndex;
}

export interface SkinManifest {
  id: string;
  files: FileIndex;
  ini: SkinIni;
}

export type ImportKind = 'beatmapset' | 'skin';

/**
 * Prefix of the ids of built-in skins: `builtin:<folder name>`. Imported ids
 * never contain `:`, so an imported skin can never shadow a built-in one.
 */
export const BUILTIN_SKIN_ID_PREFIX = 'builtin:';

/** The id of the built-in skin stored in the folder `name`. */
export function builtinSkinId(name: string): string {
  return BUILTIN_SKIN_ID_PREFIX + name;
}

/**
 * The built-in skin (Clean) used when the user has chosen none, and the one
 * that fills in whatever another skin lacks.
 */
export const DEFAULT_SKIN_ID = builtinSkinId('clean');

/**
 * The `ord://` URL of a file inside a library entry:
 *
 * - beatmap set: `ord://library/songs/<id>/<path>`
 * - imported skin: `ord://library/skins/<id>/<path>`
 * - built-in skin (id `builtin:<name>`): `ord://builtin-skin/<name>/<path>`
 *
 * `relativePath` is `/`-separated, as in a {@link FileIndex} value. The id and
 * every path segment are percent-encoded on their own, so names with spaces,
 * `#`, `%` or non-ASCII text stay intact.
 */
export function ordUrl(kind: ImportKind, id: string, relativePath: string): string {
  const encodedPath = relativePath.split('/').map(encodeURIComponent).join('/');
  if (kind === 'skin' && id.startsWith(BUILTIN_SKIN_ID_PREFIX)) {
    const name = id.slice(BUILTIN_SKIN_ID_PREFIX.length);
    return `ord://builtin-skin/${encodeURIComponent(name)}/${encodedPath}`;
  }
  const area = kind === 'beatmapset' ? 'songs' : 'skins';
  return `ord://library/${area}/${encodeURIComponent(id)}/${encodedPath}`;
}

/** Outcome of importing one path given to `library.import`. */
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
  'library.beatmapSetManifest': { request: { id: string }; response: BeatmapSetManifest };
  /** Works for built-in skins as well. */
  'library.skinManifest': { request: { id: string }; response: SkinManifest };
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
}
