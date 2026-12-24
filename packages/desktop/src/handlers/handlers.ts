/**
 * What each IPC channel does. The handlers only receive requests the
 * dispatcher has already validated; everything they need from Electron or the
 * library comes in through {@link HandlerContext}, so they can be tested
 * without either.
 */
import type {
  AppInfo,
  DifficultyPerformance,
  DifficultyPerformanceRequest,
  DroppedFile,
  ImportResult,
  IpcEventName,
  IpcEvents,
  LibraryKind,
  LocalSource,
  OpenableFolder,
  PlayPerformance,
  PlayPerformanceRequest,
} from '@ord/core';
import {
  MAX_ENTRIES_PER_SECOND,
  OrdError,
  createEntryLimit,
  isFolder,
  toIpcError,
} from '@ord/server';
import type {
  FfmpegService,
  LibraryLocationService,
  LibraryService,
  KnownPlayers,
  PictureStore,
  OsuApiService,
  TrashItem,
} from '@ord/server';
import type { CloseAnswer } from '../windows/close-guard.ts';
import type { SystemLooks } from '../files/boot-background.ts';
import type { DialogPurpose } from '../files/dialog-folders.ts';
import type { IpcHandlers } from '../ipc/dispatcher.ts';
import { saveCapture } from '../files/capture-files.ts';
import {
  NETWORK_SHARE_MESSAGE,
  createOfferedPaths,
  isLocalPath,
} from '../validate/offered-paths.ts';
import type { OfferedPaths } from '../validate/offered-paths.ts';
import { guardLibraryWrites } from './library-writes.ts';
import { createExportHandlers } from './export-handlers.ts';
import type { ExportHandlerContext } from './export-handlers.ts';
import { createAssetHandlers } from './asset-handlers.ts';
import type { AssetHandlerContext } from './asset-handlers.ts';
import { createMediaHandlers } from './media-handlers.ts';
import type { MediaHandlerContext } from './media-handlers.ts';
import { createOsuApiHandlers } from './osu-api-handlers.ts';
import { createLayoutPresetHandlers, createLayoutPresetOffers } from './layout-preset-handlers.ts';
import type { LayoutPresetHandlerContext } from './layout-preset-handlers.ts';
import { createStylePackHandlers, createStylePackOffers } from './style-pack-handlers.ts';
import { createStyleFolderHandlers } from './style-folder-handlers.ts';
import type { StyleFolderHandlerContext } from './style-folder-handlers.ts';
import type { StylePackHandlerContext } from './style-pack-handlers.ts';
import { createProjectHandlers } from './project-handlers.ts';
import type { ProjectHandlerContext } from './project-handlers.ts';
import { createSettingsHandlers } from './settings-handlers.ts';
import type { SettingsHandlerContext } from './settings-handlers.ts';
import { createThumbnailHandlers } from './thumbnail-handlers.ts';
import { createUpdateHandlers } from './update-handlers.ts';
import type { UpdateHandlerContext } from './update-handlers.ts';

/** Sends an event to the app's page (if it is open); never throws. */
export type EmitEvent = <E extends IpcEventName>(event: E, payload: IpcEvents[E]) => void;

/** The parts of Electron's open dialog the handlers use. */
export interface OpenDialogOptions {
  title: string;
  properties: Array<'openFile' | 'openDirectory' | 'multiSelections'>;
  /** Where the dialog opens; left out, the dialog opens in the folder last used for its purpose. */
  defaultPath?: string;
  filters: Array<{ name: string; extensions: string[] }>;
}

/**
 * Star ratings and pp computed on request (the server's `PerformanceService`): the main process
 * finds the difficulty's file from its set id and MD5, so the page never names a path.
 */
export interface PerformanceRequests {
  difficulty(request: DifficultyPerformanceRequest): Promise<DifficultyPerformance>;
  play(request: PlayPerformanceRequest): Promise<PlayPerformance>;
}

export interface HandlerContext
  extends
    ExportHandlerContext,
    LayoutPresetHandlerContext,
    StylePackHandlerContext,
    StyleFolderHandlerContext,
    ProjectHandlerContext,
    AssetHandlerContext,
    MediaHandlerContext,
    SettingsHandlerContext,
    UpdateHandlerContext {
  library: LibraryService;
  /** Where the library folder is, and moving it. */
  libraryLocation: Pick<
    LibraryLocationService,
    | 'path'
    | 'moving'
    | 'location'
    | 'checkMove'
    | 'move'
    | 'resetLocation'
    | 'checkUse'
    | 'use'
    | 'problem'
    | 'openChosen'
    | 'leftBehind'
    | 'refuseWrites'
  >;
  /** Moves a file or folder to the system's trash (Electron's `shell.trashItem`). */
  trashItem: TrashItem;
  /** Opens a folder in the system's file manager; rejects when it cannot. */
  openFolder(folder: string): Promise<void>;
  /** The app's cache folder (`shell.openFolder`'s `cache`). */
  cacheDir: string;
  /** The app's log folder (`shell.openFolder`'s `logs`) and where an entry from a page is written. */
  log: {
    readonly folder: string;
    write(level: 'warn' | 'error', message: string, detail?: unknown): void;
  };
  performance: PerformanceRequests;
  /** Whether this is a test build, which may write audio captures (`app.saveCapture`). */
  captureEnabled?: boolean;
  /** Answered by `app.info`. */
  appInfo: AppInfo;
  /** Logs a problem that fails no request (on this machine only). */
  warn(message: string, error: unknown): void;
  /**
   * Shows the open dialog, which starts in the folder last used for `purpose`; resolves to the
   * chosen paths, empty when cancelled.
   */
  showOpenDialog(options: OpenDialogOptions, purpose: DialogPurpose): Promise<string[]>;
  /** The user's ffmpeg: where it is and which of its encoders work. */
  ffmpeg: FfmpegService;
  emit: EmitEvent;
  /** The osu! API (`osuApi.*`). */
  osuApi: OsuApiService;
  /** The website's pictures (`osuApi.pictures`). */
  pictures: Pick<PictureStore, 'download'>;
  /** The players looked up before (`osuApi.knownPlayers`, `osuApi.copyPlayer`). */
  knownPlayers: Pick<KnownPlayers, 'list' | 'copy'>;
  /** The app window's full screen (`window.*`); false and nothing while there is no window. */
  isFullScreen(): boolean;
  setFullScreen(on: boolean): void;
  /** The page's answer to a request to close the window (`window.closeAnswer`). */
  answerClose(answer: CloseAnswer): void;
  /**
   * Keeps the page's background colour, and the text colour on it when given, for the next start
   * and applies the background to the window (`window.setBackground`); `system` carries both
   * looks of the System mode.
   */
  setBackground(color: string, text?: string, system?: SystemLooks): Promise<void>;
}

export const IMPORT_DIALOG_OPTIONS: OpenDialogOptions = {
  title: 'Import beatmaps, skins and replays',
  properties: ['openFile', 'multiSelections'],
  filters: [
    { name: 'osu! beatmaps, skins and replays', extensions: ['osz', 'osk', 'osr'] },
    { name: 'All files', extensions: ['*'] },
  ],
};

/** The open dialog of `dialog.pickExecutable`: one file, programs first on Windows. */
export function executableDialogOptions(
  title: string,
  platform: NodeJS.Platform = process.platform,
): OpenDialogOptions {
  const all = { name: 'All files', extensions: ['*'] };
  return {
    title,
    properties: ['openFile'],
    filters: platform === 'win32' ? [{ name: 'Programs', extensions: ['exe'] }, all] : [all],
  };
}

/** The kinds of library lists that the successful imports among `results` changed, in a fixed order. */
export function changedKinds(results: readonly ImportResult[]): LibraryKind[] {
  const kinds: LibraryKind[] = [];
  if (results.some((result) => result.ok && result.type === 'beatmapset')) kinds.push('songs');
  if (results.some((result) => result.ok && result.type === 'skin')) kinds.push('skins');
  if (results.some((result) => result.ok && result.type === 'replay')) kinds.push('replays');
  return kinds;
}

/**
 * The channels that fail with LIBRARY_MOVING while the library folder moves (see
 * `library.move`): those that list, read or change the library's items, and another move.
 */
export const REFUSED_WHILE_MOVING = [
  'library.listBeatmapSets',
  'library.listSkins',
  'library.skinPresence',
  'library.unlistedSkins',
  'library.beatmapSetManifest',
  'library.skinManifest',
  'library.listReplays',
  'library.import',
  'library.listImportVideos',
  'library.delete',
  'shell.showItem',
  'shell.openLibraryFolder',
  'library.move',
  'library.resetLocation',
  'library.checkUse',
  'library.use',
  'library.openChosen',
  'pp.difficulty',
  'pp.play',
  // Layout presets and their files are kept in the library folder.
  'layoutPresets.list',
  'layoutPresets.listNewer',
  'layoutPresets.get',
  'layoutPresets.save',
  'layoutPresets.pendingUpgrades',
  'layoutPresets.writeUpgraded',
  'layoutPresets.rename',
  'layoutPresets.duplicate',
  'layoutPresets.delete',
  'layoutPresets.exportFile',
  'layoutPresets.previewImport',
  'layoutPresets.import',
  // The drafts of folders of styles are kept in the library folder. What watches the folders
  // waits while it moves; following a project, showing a version and stopping touch no file.
  'styleFolders.create',
  'styleFolders.open',
  'styleFolders.previewLook',
  'styleFolders.createLook',
  'styleFolders.applied',
  'styleFolders.saveLayout',
  'styleFolders.saveToMine',
  'styleFolders.useVersion',
  'styleFolders.saveAs',
  'styleFolders.offer',
  'styleFolders.drafts',
  // So are the studio's projects.
  'projects.list',
  'projects.get',
  'projects.setAside',
  'projects.save',
  'projects.rename',
  'projects.duplicate',
  'projects.delete',
  'projects.keepPictures',
  'projects.exportPlan',
  'projects.exportFile',
  'projects.exportInto',
  'projects.previewImport',
  'projects.import',
  // So are the files of the elements the user adds.
  'assets.list',
  'dialog.pickAsset',
  'assets.addPicture',
  'assets.removeUnused',
  'assets.unused',
  'assets.trash',
  // A player's kept pictures are copied there.
  'osuApi.copyPlayer',
  // Files being brought into the library are written to it.
  'media.import',
  'media.relink',
  'media.acceptChange',
  'media.removeLink',
  'media.copyLinked',
  // The portable settings are a file of the library folder.
  'settings.writePortable',
  'settings.exportFile',
] as const satisfies readonly (keyof IpcHandlers)[];

/** `handlers` with the channels of {@link REFUSED_WHILE_MOVING} refused while `moving()`. */
function refuseWhileMoving(handlers: IpcHandlers, moving: () => boolean): IpcHandlers {
  const guarded = { ...handlers };
  for (const channel of REFUSED_WHILE_MOVING) {
    const handler = handlers[channel] as (request: unknown) => Promise<unknown>;
    (guarded as Record<string, (request: unknown) => Promise<unknown>>)[channel] = async (
      request,
    ) => {
      if (moving()) {
        throw new OrdError('LIBRARY_MOVING', 'The library is being moved; try again afterwards.');
      }
      return handler(request);
    };
  }
  return guarded;
}

/** Most files and folders offered for import whose tokens are kept (a drop sends up to 1,000). */
const MAX_OFFERED_IMPORTS = 4000;
/**
 * Most picked folders, checked move targets and executables whose tokens are kept; older tokens
 * are forgotten.
 */
const MAX_OFFERED_FOLDERS = 32;
const MAX_OFFERED_MOVE_TARGETS = 8;
const MAX_OFFERED_USE_TARGETS = 8;
const MAX_OFFERED_EXECUTABLES = 8;

/** The file name at the end of `file`, either platform's separators, for the user. */
function fileName(file: string): string {
  return (
    file
      .split(/[\\/]/)
      .filter((part) => part !== '')
      .pop() ?? file
  );
}

/** A token for the dropped `file` from `offered`, or why it is refused. */
function droppedFile(offered: OfferedPaths, file: string): DroppedFile {
  if (isLocalPath(file)) return { ok: true, token: offered.offer(file) };
  const message = /^[\\/]{2}/.test(file)
    ? NETWORK_SHARE_MESSAGE
    : 'This is not a file on this computer.';
  return { ok: false, name: fileName(file), error: { code: 'BAD_REQUEST', message } };
}

/** The path of the folder `name` (`shell.openFolder`); null when there is none. */
async function knownFolder(context: HandlerContext, name: OpenableFolder): Promise<string | null> {
  if (name === 'cache') return context.cacheDir;
  if (name === 'logs') return context.log.folder;
  const status = (await context.library.sources()).find((entry) => entry.source === name);
  return status?.path ?? null;
}

/** The folder the installation `source` reads now; BAD_REQUEST when it reads none. */
async function currentFolder(context: HandlerContext, source: LocalSource): Promise<string> {
  const known = (await context.library.sources()).find((entry) => entry.source === source);
  if (known?.path == null) {
    throw new OrdError('BAD_REQUEST', `Choose the folder of osu! ${source} first.`);
  }
  return known.path;
}

export function createHandlers(context: HandlerContext): IpcHandlers {
  const { library, libraryLocation } = context;
  // The page names the files, folders and programs the user chose or dropped by tokens.
  // The files offered for install: those picked, and those made from a watched folder.
  const stylePackOffers = createStylePackOffers();
  const layoutPresetOffers = createLayoutPresetOffers();
  const imports = createOfferedPaths(
    MAX_OFFERED_IMPORTS,
    'That file is no longer at hand; choose it again.',
  );
  const folders = createOfferedPaths(
    MAX_OFFERED_FOLDERS,
    'That folder is no longer at hand; choose it again.',
  );
  // Only a target `library.checkMove` answered may be moved to.
  const moveTargets = createOfferedPaths(
    MAX_OFFERED_MOVE_TARGETS,
    'That folder is no longer at hand; choose it again.',
  );
  // Only a folder `library.checkUse` answered may be used as the library.
  const useTargets = createOfferedPaths(
    MAX_OFFERED_USE_TARGETS,
    'That folder is no longer at hand; choose it again.',
  );
  const leftFolders = createOfferedPaths(
    MAX_OFFERED_FOLDERS,
    'The old library folder is no longer at hand.',
  );
  const executables = createOfferedPaths(
    MAX_OFFERED_EXECUTABLES,
    'That program is no longer at hand; choose it again.',
  );
  const pageEntries = createEntryLimit((count) =>
    context.log.write(
      'warn',
      `[page] ${count} more entries were dropped (over ${MAX_ENTRIES_PER_SECOND} a second).`,
    ),
  );
  const handlers: IpcHandlers = {
    'app.info': async () => ({
      ...context.appInfo,
      dataDir: libraryLocation.path,
    }),
    'app.log': async ({ level, message, detail }) => {
      // A page that fails in a loop must not keep the main process writing.
      if (!pageEntries.allow()) return null;
      context.log.write(level, `[page] ${message}`, detail ?? undefined);
      return null;
    },
    'app.saveCapture': async ({ files }) => {
      if (context.captureEnabled !== true)
        throw new OrdError('BAD_REQUEST', 'Audio capture is only in test builds.');
      return { folder: await saveCapture(context.log.folder, files) };
    },
    'library.listBeatmapSets': () => library.listBeatmapSets(),
    'library.listSkins': () => library.listSkins(),
    'library.skinPresence': ({ ids }) => library.skinPresence(ids),
    'library.unlistedSkins': () => library.unlistedSkins(),
    'library.beatmapSetManifest': ({ id }) => library.beatmapSetManifest(id),
    'library.skinManifest': ({ id }) => library.skinManifest(id),
    'library.listReplays': ({ beatmapMd5 }) => library.listReplays(beatmapMd5),
    'library.listImportVideos': async ({ tokens }) => {
      const files: { token: string; path: string }[] = [];
      for (const token of tokens) {
        try {
          files.push({ token, path: imports.path(token) });
        } catch {
          // A token that is not known any more: `library.import` reports it.
        }
      }
      const found = await library.listImportVideos(files.map((file) => file.path));
      return files.flatMap(({ token }, index) => {
        const offer = found[index];
        return offer ? [{ token, ...offer }] : [];
      });
    },
    'library.import': async ({ tokens, videos }) => {
      const known = tokens.map((token) => {
        try {
          return imports.path(token);
        } catch (error) {
          return toIpcError(error);
        }
      });
      const paths = known.filter((entry) => typeof entry === 'string');
      const imported = await library.importPaths(paths, { videos: videos === true });
      // One result per token, in order: those the store no longer knows fail on their own.
      let next = 0;
      const results = known.map((entry): ImportResult =>
        typeof entry === 'string' ? imported[next++]! : { path: '', ok: false, error: entry },
      );
      const kinds = changedKinds(results);
      // Sent once the library already holds the new items, so a page that
      // refreshes on the event lists them.
      if (kinds.length > 0) context.emit('library.changed', { kinds });
      return results;
    },
    'dialog.openImportFiles': async () =>
      (await context.showOpenDialog(IMPORT_DIALOG_OPTIONS, 'import-library-files')).map((file) =>
        imports.offer(file),
      ),
    'library.dropFiles': async ({ paths }) => paths.map((file) => droppedFile(imports, file)),
    'sources.status': () => library.sources(),
    'sources.configure': async ({ source, mode, folder, songsFolder }) => {
      if (mode !== 'manual') return library.configureSource({ source, mode });
      const root =
        folder === undefined ? await currentFolder(context, source) : folders.path(folder);
      return library.configureSource({
        source,
        mode,
        path: root,
        ...(songsFolder === undefined
          ? {}
          : { songsPath: songsFolder === null ? null : folders.path(songsFolder) }),
      });
    },
    'sources.rescan': ({ sources }) => {
      // Rescanning everything reads the library's own folder again too, on its own: the
      // channel answers at once, and a failure there never stops the installations' rescan.
      if (sources === undefined) {
        library.rereadImported().then(
          (kinds) => {
            if (kinds.length > 0) context.emit('library.changed', { kinds });
          },
          (error: unknown) => context.warn('The library folder could not be read again.', error),
        );
      }
      return library.rescan(sources);
    },
    'sources.check': () => library.checkSources(),
    'sources.findSkins': async ({ ids }) => {
      await library.findSkins(ids);
      return null;
    },
    'dialog.pickFolder': async ({ title }) => {
      const folder = await context.pickFolder(title);
      return folder === null ? null : { token: folders.offer(folder), path: folder };
    },
    'library.delete': async ({ items }) => {
      const results = await library.deleteItems(items, context.trashItem);
      const deleted = new Set(results.filter((result) => result.ok).map((result) => result.kind));
      const kinds = (['songs', 'skins', 'replays'] as const).filter((kind) => deleted.has(kind));
      if (kinds.length > 0) context.emit('library.changed', { kinds });
      return results;
    },
    'shell.showItem': async (item) => {
      context.showInFolder(await library.itemPath(item));
      return null;
    },
    'shell.openLibraryFolder': async () => {
      await context.openFolder(libraryLocation.path);
      return null;
    },
    'shell.openFolder': async ({ folder }) => {
      const known = await knownFolder(context, folder);
      if (known === null || !(await isFolder(known))) {
        throw new OrdError('NOT_FOUND', `There is no ${folder} folder to open.`);
      }
      await context.openFolder(known);
      return null;
    },
    'library.location': () => libraryLocation.location(),
    'library.checkMove': async ({ folder }) => {
      const check = await libraryLocation.checkMove(folders.path(folder));
      return { ...check, token: moveTargets.offer(check.target) };
    },
    'library.move': ({ token }) => libraryLocation.move(moveTargets.path(token)),
    'library.resetLocation': () => libraryLocation.resetLocation(),
    'library.checkUse': async ({ folder }) => {
      const check = await libraryLocation.checkUse(folders.path(folder));
      return { ...check, token: useTargets.offer(check.target) };
    },
    'library.use': ({ token }) => libraryLocation.use(useTargets.path(token)),
    'library.problem': ({ again }) => libraryLocation.problem(again === true),
    'library.openChosen': () => libraryLocation.openChosen(),
    'library.leftBehind': async ({ told }) =>
      (await libraryLocation.leftBehind(told === true)).map((left) => ({
        ...left,
        token: leftFolders.offer(left.folder),
      })),
    'library.openLeft': async ({ token }) => {
      const folder = leftFolders.path(token);
      if (!(await isFolder(folder))) {
        throw new OrdError('NOT_FOUND', 'The old library folder is no longer there.');
      }
      await context.openFolder(folder);
      return null;
    },
    'pp.difficulty': (request) => context.performance.difficulty(request),
    'pp.play': (request) => context.performance.play(request),
    'window.isFullScreen': async () => context.isFullScreen(),
    'window.closeAnswer': async ({ answer }) => {
      context.answerClose(answer);
      return null;
    },
    'window.setFullScreen': async ({ on }) => {
      context.setFullScreen(on);
      return null;
    },
    'window.setBackground': async ({ color, text, system }) => {
      await context.setBackground(color, text, system);
      return null;
    },
    // Video export, storage and the render window (ExportChannels).
    ...createExportHandlers(context),
    // ffmpeg.
    'ffmpeg.status': () => context.ffmpeg.status(),
    'ffmpeg.refresh': () => context.ffmpeg.refresh(),
    'ffmpeg.configure': ({ token }) =>
      context.ffmpeg.configure(token === null ? null : executables.path(token)),
    'ffmpeg.testEncoders': () => context.ffmpeg.testEncoders(),
    'dialog.pickExecutable': async ({ title }) => {
      const [file] = await context.showOpenDialog(executableDialogOptions(title), 'choose-ffmpeg');
      return file === undefined ? null : executables.offer(file);
    },
    // The osu! API (OsuApiChannels).
    ...createOsuApiHandlers(context),
    // Layout presets (LayoutPresetChannels).
    ...createLayoutPresetHandlers(context, layoutPresetOffers),
    // Style packs (StylePackChannels).
    ...createStylePackHandlers(context, stylePackOffers),
    // Folders of styles being edited (StyleFolderChannels).
    ...createStyleFolderHandlers(context, stylePackOffers, layoutPresetOffers),
    // The studio's projects (ProjectChannels).
    ...createProjectHandlers(context),
    // The library's asset folder (AssetChannels).
    ...createAssetHandlers(context),
    // The media files of the library (MediaChannels).
    ...createMediaHandlers(context, imports),
    // The settings (SettingsChannels).
    ...createSettingsHandlers(context),
    // Thumbnails (ThumbnailChannels).
    ...createThumbnailHandlers(context),
    // The check for a newer version (UpdateChannels).
    ...createUpdateHandlers(context),
  };
  return refuseWhileMoving(
    guardLibraryWrites(handlers, (places) => libraryLocation.refuseWrites(places)),
    () => libraryLocation.moving,
  );
}
