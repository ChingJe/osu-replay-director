/**
 * The contract between the renderer (`web`) and the Electron main process
 * (`desktop`): the IPC channels and their request and response payloads. The
 * `window.ord` bridge the preload script exposes is in `api-bridge.ts`; the library's
 * payloads are in `api-library.ts` and those of the local osu! installations in
 * `api-installs.ts`.
 *
 * Rules for evolving this file:
 * - New channels may be added; the request or response shape of an existing
 *   channel must not change without a major version bump.
 * - Every payload must survive the structured clone algorithm (plain data only).
 */

import type {
  BeatmapSetInfo,
  BeatmapSetManifest,
  DroppedFile,
  ImportResult,
  ImportVideoOffer,
  LibraryKind,
  ReplayInfo,
  SkinInfo,
  SkinManifest,
  SkinPresence,
  UnlistedSkin,
} from './api-library.ts';
import type {
  LocalSource,
  LocalSourceMode,
  LocalSourceStatus,
  OpenableFolder,
  ScanPhase,
} from './api-installs.ts';
import type {
  DeleteResult,
  LibraryItemKey,
  LibraryLocation,
  LibraryProblem,
  LinkWait,
  MoveProgress,
  OfferedLeftBehind,
  OfferedMoveCheck,
  OfferedUseCheck,
  PickedFolder,
} from './api-operations.ts';
import { isPlainObject } from './field-checks.ts';
import { EXPORT_IPC_CHANNELS } from './api-export.ts';
import type { ExportChannels, ExportEvents } from './api-export.ts';
import { OSU_API_IPC_CHANNELS } from './api-osu.ts';
import type { OsuApiChannels, OsuApiEvents } from './api-osu.ts';
import { ASSET_IPC_CHANNELS } from './api-assets.ts';
import { MEDIA_IPC_CHANNELS, MEDIA_IPC_EVENTS } from './api-media.ts';
import type { MediaChannels, MediaEvents } from './api-media.ts';
import type { AssetChannels } from './api-assets.ts';
import { LAYOUT_PRESET_IPC_CHANNELS } from './api-layout-presets.ts';
import type { LayoutPresetChannels, LayoutPresetEvents } from './api-layout-presets.ts';
import { STYLE_FOLDER_IPC_CHANNELS } from './api-style-folders.ts';
import type { StyleFolderChannels, StyleFolderEvents } from './api-style-folders.ts';
import { STYLE_PACK_IPC_CHANNELS } from './api-style-packs.ts';
import type { StylePackChannels, StylePackEvents } from './api-style-packs.ts';
import { PROJECT_IPC_CHANNELS } from './api-projects.ts';
import type { ProjectChannels, ProjectEvents } from './api-projects.ts';
import { SETTINGS_IPC_CHANNELS } from './api-settings.ts';
import type { SettingsChannels } from './api-settings.ts';
import { THUMBNAIL_IPC_CHANNELS } from './api-thumbnail.ts';
import { PRACTICE_IPC_CHANNELS } from './api-practice.ts';
import type { PracticeChannels } from './api-practice.ts';
import { UPDATE_IPC_CHANNELS } from './api-updates.ts';
import type { UpdateChannels } from './api-updates.ts';
import type { ThumbnailChannels } from './api-thumbnail.ts';
import { WINDOW_IPC_CHANNELS } from './api-window.ts';
import type { WindowChannels, WindowEvents } from './api-window.ts';
import type {
  DifficultyPerformance,
  DifficultyPerformanceRequest,
  PerformanceProgress,
  PlayPerformance,
  PlayPerformanceRequest,
} from './api-performance.ts';

export interface AppInfo {
  version: string;
  platform: string;
  /** The library folder (see docs/development.md for the per-platform default). */
  dataDir: string;
  /** The cache folder, absolute: what the app can make again (shown in the settings). */
  cacheDir: string;
}

// ---------------------------------------------------------------------------
// Errors and results
// ---------------------------------------------------------------------------

export const CHOOSE_OSU_AGAIN =
  'The file with your osu! folders was damaged, so it is not known which folders are osu!’s. Choose both osu! stable and osu! lazer again in the settings, under osu! folders, also one you do not have, then try again.';

export const NO_FFMPEG =
  'No working ffmpeg was found. Choose it in Settings → Video export, then try again.';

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
  /** The request asks for something that is there already (a project id or a name that is taken). */
  'CONFLICT',
  /** A file or folder is locked by another program (common on Windows); retrying later may work. */
  'IN_USE',
  /**
   * The local osu! installation an item belongs to cannot be read right now
   * (for example osu!lazer's items while the helper program is missing).
   */
  'SOURCE_UNAVAILABLE',
  'BAD_REQUEST',
  /** The page made a call that is not one (an unknown channel, a request of another shape). */
  'INVALID_CALL',
  'INTERNAL',
  /** Asked to delete or change an item of a local osu! installation or a built-in skin. */
  'READ_ONLY',
  /** The folder to move the library to holds what may not be there. */
  'TARGET_NOT_EMPTY',
  /** The drive to move the library to has too little free space. */
  'NO_SPACE',
  /** The library is being moved; try again when the move has ended. */
  'LIBRARY_MOVING',
  /** Files are being imported into the library; it cannot be moved until they are done or cancelled. */
  'IMPORT_RUNNING',
  'EXPORT_RUNNING',
  /** A library move failed in a way that leaves the library unusable until the app restarts. */
  'RESTART_REQUIRED',
  /**
   * Another program holds files open that an earlier library move is still to remove from the old
   * folder; the library is not moved again until they are gone (each move and start tries again).
   */
  'OLD_LIBRARY_LEFT',
  /** The helper program that computes star ratings and pp is missing or does not work. */
  'HELPER_UNAVAILABLE',
  /** A file could not be written (permission denied, a read-only folder, a failing drive). */
  'WRITE_FAILED',
  /** A folder is not there or does not answer (a drive that is not connected, say). */
  'FOLDER_UNREACHABLE',
  /** A newer version of the application made the file, which is therefore not written over. */
  'NEWER_VERSION',
  /** The file was written elsewhere (another computer) since this run last read or wrote it. */
  'CHANGED_ELSEWHERE',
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
  /** The system has no program that opens the video. */
  'NO_PLAYER',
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
 * Every channel. The export, osu! API, window, layout preset and asset channels are declared next to
 * their payloads: `ExportChannels` (`api-export.ts`), `OsuApiChannels` (`api-osu.ts`),
 * `WindowChannels` (`api-window.ts`), `LayoutPresetChannels` (`api-layout-presets.ts`), `AssetChannels`
 * (`api-assets.ts`), `SettingsChannels` (`api-settings.ts`) and `ThumbnailChannels` (`api-thumbnail.ts`).
 */
export interface IpcContract
  extends
    ExportChannels,
    OsuApiChannels,
    WindowChannels,
    LayoutPresetChannels,
    StylePackChannels,
    StyleFolderChannels,
    ProjectChannels,
    AssetChannels,
    MediaChannels,
    SettingsChannels,
    ThumbnailChannels,
    UpdateChannels,
    PracticeChannels {
  'app.info': { request: EmptyRequest; response: AppInfo };
  /**
   * Writes an entry to the application's log file (on this computer only): an error or warning the
   * page showed the user, or an exception it did not catch. `detail` is more of the failure (a
   * stack) or null. The main process cleans secrets out of both before writing.
   */
  'app.log': {
    request: { level: 'warn' | 'error'; message: string; detail: string | null };
    response: null;
  };
  /**
   * Test builds only: writes the files of an audio capture into a new folder of the application's
   * logs folder (`audio-captures/<time>`) and answers its path. A name is a plain file name.
   */
  'app.saveCapture': {
    request: { files: { name: string; data: ArrayBuffer }[] };
    response: { folder: string };
  };
  'library.listBeatmapSets': { request: EmptyRequest; response: BeatmapSetInfo[] };
  /** Includes the built-in skins (`builtin: true`). */
  'library.listSkins': { request: EmptyRequest; response: SkinInfo[] };
  /** Whether each of the skins `ids` can be read, is away or is gone, in the order of `ids`. */
  'library.skinPresence': { request: { ids: string[] }; response: SkinPresence[] };
  'library.unlistedSkins': { request: EmptyRequest; response: UnlistedSkin[] };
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
  /**
   * Imports the files and folders the tokens name (from `dialog.openImportFiles` or
   * `library.dropFiles`): one result per token, in the same order. A token the main process
   * does not know (any more) gives a NOT_FOUND result; the page never sends a path here.
   */
  'library.import': { request: { tokens: string[]; videos?: boolean }; response: ImportResult[] };
  /**
   * Which of the `.osz` files the tokens name hold the video a beatmap names (its `Video`
   * event), and what the videos take once extracted, without extracting anything. Only those
   * with a video are listed, in the order of the tokens; a token that is no `.osz` or cannot be
   * read is left out (`library.import` reports it). `library.import` with `videos` keeps the
   * videos; without it they are left out, as every other video in the archive always is.
   */
  'library.listImportVideos': { request: { tokens: string[] }; response: ImportVideoOffer[] };
  /**
   * Shows the open dialog for files to import; a token for each file the user picked (for
   * `library.import`), an empty array when the dialog was cancelled.
   */
  'dialog.openImportFiles': { request: EmptyRequest; response: string[] };
  /**
   * Tokens for the files and folders dropped on the page (for `library.import`), by the paths
   * the preload read from them (only `OrdBridge.dropFiles` calls it), at most 1,000: one answer
   * per path, in
   * order. Only absolute paths on this computer get a token; a relative path, a path on a
   * network share or one with NUL is refused on its own (BAD_REQUEST), the others still get
   * theirs.
   */
  'library.dropFiles': { request: { paths: string[] }; response: DroppedFile[] };
  /** The state of both local osu! installations (stable first). */
  'sources.status': { request: EmptyRequest; response: LocalSourceStatus[] };
  /**
   * Changes the settings of one local installation, then scans it again
   * (cancelling a scan in progress). `folder` and `songsFolder` are tokens of folders picked
   * with `dialog.pickFolder`, only used when `mode` is `manual`: the installation's folder (when
   * absent, the folder it reads now; BAD_REQUEST when there is none), and stable's Songs folder
   * (null: `<folder>/Songs`; stable only). NOT_FOUND for a token the main process does not know.
   */
  'sources.configure': {
    request: {
      source: LocalSource;
      mode: LocalSourceMode;
      folder?: string;
      songsFolder?: string | null;
    };
    response: LocalSourceStatus;
  };
  /**
   * Reads the given installations again (both when `sources` is absent, and then also the
   * library's own folder, with `library.changed` if it changed), ignoring what the cache says is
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
  /**
   * Looks whether an osu! folder that one of the skins `ids`, which are away, was listed in can be
   * found again (any osu! folder, for a skin never listed), or the skin's own folder in it, and
   * reads that installation only then. The player calls it now and then while a skin of the
   * project is away. An id of another source is passed over.
   */
  'sources.findSkins': { request: { ids: string[] }; response: null };
  /**
   * Shows a folder picker; resolves to the chosen folder (a token for the channels that use
   * it, and its path to show), or null when cancelled.
   */
  'dialog.pickFolder': { request: { title: string }; response: PickedFolder | null };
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
  /**
   * Checks where (see `MoveCheck.target`) and whether the library can move to the folder
   * `folder` names (a `dialog.pickFolder` token); changes nothing. The answer's `token` names
   * its `target`, for `library.move`.
   */
  'library.checkMove': { request: { folder: string }; response: OfferedMoveCheck };
  /**
   * Moves the library to the folder `token` names (`OfferedMoveCheck.token`: the checked
   * `target`, used as it is; NOT_FOUND for a token the main process does not know): copies and
   * verifies every file of the library, switches to the new folder, then removes the old files that
   * have not changed since. Whatever else is in the old folder stays there (`library.leftBehind`). On any failure
   * the copy is removed and the library stays where it was. Answers when done; progress comes as
   * `library.moveProgress` events. The cache folder is separate and does not move.
   *
   * Before calling, the renderer leaves the player and stops its own work on library files
   * (song previews, thumbnail decoding, `ord://` loads); the main process does not stop them.
   *
   * Fails with the code of the first problem `library.checkMove` would report
   * (`TARGET_NOT_EMPTY`, `NO_SPACE`, otherwise BAD_REQUEST), with `IN_USE` when a file is locked
   * (by another program, or a page still reading it; nothing has moved then), and with
   * `LIBRARY_MOVING` when a move is already running, with `IMPORT_RUNNING` while media files are
   * being imported into the library, and with `EXPORT_RUNNING` while a job of the export queue
   * runs or waits (also while the queue is paused). While it runs, these channels fail with
   * `LIBRARY_MOVING`: `library.listBeatmapSets`, `library.listSkins`, `library.skinPresence`,
   * `library.unlistedSkins`,
   * `library.beatmapSetManifest`, `library.skinManifest`, `library.listReplays`,
   * `library.import`, `library.listImportVideos`, `library.delete`, `shell.showItem`,
   * `shell.openLibraryFolder`,
   * `library.move`, `library.resetLocation`, `export.enqueue`, `pp.difficulty`, `pp.play` and the `layoutPresets.*`
   * channels but `layoutPresets.pickFile`; `ord://` requests
   * for imported files fail. The others (`app.info`, `dialog.*`, `sources.*`,
   * `library.location`, `library.checkMove`) answer as usual.
   */
  'library.move': { request: { token: string }; response: LibraryLocation };
  /**
   * Moves the library back to the default folder, like `library.move`; nothing when it is there.
   * Other things in that folder stay as they are; TARGET_NOT_EMPTY names one whose name the library
   * needs.
   */
  'library.resetLocation': { request: EmptyRequest; response: LibraryLocation };
  /**
   * Checks whether the folder `folder` names (a `dialog.pickFolder` token) can be used as the
   * library folder: it must already be a library (made by this application, on this computer or
   * another). Changes nothing. The answer's `token` names its `target`, for `library.use`.
   */
  'library.checkUse': { request: { folder: string }; response: OfferedUseCheck };
  /**
   * Points the application at the existing library folder `token` names
   * (`OfferedUseCheck.token`; NOT_FOUND for a token the main process does not know): the
   * setting is changed and the library opens that folder. Nothing is copied, moved or deleted,
   * in the old folder or the new one; the projects, layout presets, asset files and portable
   * settings of that folder are the ones in use from then on. Fails with BAD_REQUEST when
   * `library.checkUse` would report a problem, and with `LIBRARY_MOVING`, `IMPORT_RUNNING` and
   * `EXPORT_RUNNING` as `library.move` does. When folders of that library are links out of it, the
   * main process asks the user whether those places are only for the application: a no is
   * CANCELLED and changes nothing. The renderer reloads its page afterwards, as it reads its
   * settings once when it starts.
   */
  'library.use': { request: { token: string }; response: LibraryLocation };
  /**
   * May take seconds while a drive does not answer. With `again` the open library is looked at anew, so
   * that a folder that no longer leads into osu! is written again; the open library stays open.
   */
  'library.problem': { request: { again?: boolean }; response: LibraryProblem | null };
  /**
   * Opens the folder the next start would; the choice stays as it is. NOT_FOUND while that is not
   * there, WRITE_FAILED while it leads into osu!, CANCELLED when the user does not confirm its links
   * (see `library.use`), else fails as `library.move` does. The renderer reloads its page
   * afterwards.
   */
  'library.openChosen': { request: EmptyRequest; response: LibraryLocation };
  /**
   * What moves of the library left behind and the user was not told yet; answers once the old files
   * of a move that was cut short are removed. With `told` they were shown, and are not answered again.
   */
  'library.leftBehind': { request: { told?: boolean }; response: OfferedLeftBehind[] };
  /** Opens the folder `token` names (`OfferedLeftBehind.token`) in the system's file manager. */
  'library.openLeft': { request: { token: string }; response: null };
  /**
   * Star rating, SS pp, strain graph and the build-up of the star rating of a difficulty under
   * some mods. NOT_FOUND for a set or MD5 not in the library; HELPER_UNAVAILABLE.
   */
  'pp.difficulty': { request: DifficultyPerformanceRequest; response: DifficultyPerformance };
  /** pp over time of a play given as judgement snapshots, with its final and FC pp; errors as `pp.difficulty`, and BAD_REQUEST for snapshots beyond the beatmap. */
  'pp.play': { request: PlayPerformanceRequest; response: PlayPerformance };
}

export type IpcChannel = keyof IpcContract;
export type IpcRequest<C extends IpcChannel> = IpcContract[C]['request'];
export type IpcResponse<C extends IpcChannel> = IpcContract[C]['response'];

/** Every channel of {@link IpcContract}; the compiler checks the list is complete. */
export const IPC_CHANNELS = [
  'app.info',
  'app.log',
  'app.saveCapture',
  'library.listBeatmapSets',
  'library.listSkins',
  'library.skinPresence',
  'library.unlistedSkins',
  'library.beatmapSetManifest',
  'library.skinManifest',
  'library.listReplays',
  'library.import',
  'library.listImportVideos',
  'library.dropFiles',
  'dialog.openImportFiles',
  'sources.status',
  'sources.configure',
  'sources.rescan',
  'sources.check',
  'sources.findSkins',
  'dialog.pickFolder',
  'library.delete',
  'shell.showItem',
  'shell.openLibraryFolder',
  'shell.openFolder',
  'library.location',
  'library.checkMove',
  'library.move',
  'library.resetLocation',
  'library.checkUse',
  'library.use',
  'library.problem',
  'library.openChosen',
  'library.leftBehind',
  'library.openLeft',
  'pp.difficulty',
  'pp.play',
  ...EXPORT_IPC_CHANNELS,
  ...OSU_API_IPC_CHANNELS,
  ...WINDOW_IPC_CHANNELS,
  ...LAYOUT_PRESET_IPC_CHANNELS,
  ...STYLE_PACK_IPC_CHANNELS,
  ...STYLE_FOLDER_IPC_CHANNELS,
  ...PROJECT_IPC_CHANNELS,
  ...ASSET_IPC_CHANNELS,
  ...MEDIA_IPC_CHANNELS,
  ...SETTINGS_IPC_CHANNELS,
  ...THUMBNAIL_IPC_CHANNELS,
  ...UPDATE_IPC_CHANNELS,
  ...PRACTICE_IPC_CHANNELS,
] as const satisfies readonly IpcChannel[];

// Fails to compile when a channel is added to IpcContract but not to IPC_CHANNELS.
type MissingChannels = Exclude<IpcChannel, (typeof IPC_CHANNELS)[number]>;
const allChannelsListed: [MissingChannels] extends [never] ? true : false = true;
void allChannelsListed;

export { isPlainObject };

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
export interface IpcEvents
  extends
    ExportEvents,
    OsuApiEvents,
    WindowEvents,
    LayoutPresetEvents,
    StylePackEvents,
    StyleFolderEvents,
    MediaEvents,
    ProjectEvents {
  /** Items were added to, replaced in or removed from the library; lists of these kinds are stale. */
  'library.changed': { kinds: LibraryKind[] };
  /** Progress of reading a local installation; at most every 100 ms per source. */
  'library.scanProgress': { source: LocalSource; phase: ScanPhase; done: number; total: number };
  /** The state of a local installation changed (a scan started, ended or failed; new settings). */
  'sources.changed': { statuses: LocalSourceStatus[] };
  'library.problemChanged': { problem: LibraryProblem | null };
  'library.linkWait': { wait: LinkWait | null };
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
  'library.problemChanged',
  'library.linkWait',
  'library.moveProgress',
  'library.ppProgress',
  'window.fullScreenChanged',
  'window.closeRequested',
  'export.changed',
  'export.progress',
  'exportWorker.wake',
  'osuApi.changed',
  'layoutPresets.changed',
  'stylePacks.changed',
  'styleFolders.changed',
  'projects.changed',
  ...MEDIA_IPC_EVENTS,
] as const satisfies readonly IpcEventName[];

// Fails to compile when an event is added to IpcEvents but not to IPC_EVENTS.
type MissingEvents = Exclude<IpcEventName, (typeof IPC_EVENTS)[number]>;
const allEventsListed: [MissingEvents] extends [never] ? true : false = true;
void allEventsListed;

export function isIpcEventName(value: unknown): value is IpcEventName {
  return typeof value === 'string' && (IPC_EVENTS as readonly string[]).includes(value);
}
