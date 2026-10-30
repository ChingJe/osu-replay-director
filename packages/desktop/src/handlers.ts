/**
 * What each IPC channel does. The handlers only receive requests the
 * dispatcher has already validated; everything they need from Electron or the
 * library comes in through {@link HandlerContext}, so they can be tested
 * without either.
 */
import { stat } from 'node:fs/promises';
import type {
  AppInfo,
  DifficultyPerformance,
  DifficultyPerformanceRequest,
  ImportResult,
  IpcEventName,
  IpcEvents,
  LibraryKind,
  OpenableFolder,
  PlayPerformance,
  PlayPerformanceRequest,
} from '@ord/core';
import { OrdError } from '@ord/server';
import type {
  FfmpegService,
  LibraryLocationService,
  LibraryService,
  OsuApiService,
  TrashItem,
} from '@ord/server';
import type { IpcHandlers } from './dispatcher.ts';
import { createExportHandlers } from './export-handlers.ts';
import type { ExportHandlerContext } from './export-handlers.ts';
import { createAssetHandlers } from './asset-handlers.ts';
import type { AssetHandlerContext } from './asset-handlers.ts';
import { createOsuApiHandlers } from './osu-api-handlers.ts';
import { createProfileHandlers } from './profile-handlers.ts';
import type { ProfileHandlerContext } from './profile-handlers.ts';

/** Sends an event to the app's page (if it is open); never throws. */
export type EmitEvent = <E extends IpcEventName>(event: E, payload: IpcEvents[E]) => void;

/** The parts of Electron's open dialog the handlers use. */
export interface OpenDialogOptions {
  title: string;
  properties: Array<'openFile' | 'multiSelections'>;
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
  extends ExportHandlerContext, ProfileHandlerContext, AssetHandlerContext {
  library: LibraryService;
  /** Where the library folder is, and moving it. */
  libraryLocation: Pick<
    LibraryLocationService,
    'path' | 'moving' | 'location' | 'checkMove' | 'move' | 'resetLocation'
  >;
  /** Moves a file or folder to the system's trash (Electron's `shell.trashItem`). */
  trashItem: TrashItem;
  /** Opens a folder in the system's file manager; rejects when it cannot. */
  openFolder(folder: string): Promise<void>;
  /** The app's cache folder (`shell.openFolder`'s `cache`). */
  cacheDir: string;
  performance: PerformanceRequests;
  /** Answered by `app.info`. */
  appInfo: AppInfo;
  /** Logs a problem that fails no request (on this machine only). */
  warn(message: string, error: unknown): void;
  /** Shows the open dialog; resolves to the chosen paths, empty when cancelled. */
  showOpenDialog(options: OpenDialogOptions): Promise<string[]>;
  /** Shows a folder picker; resolves to the chosen folder, null when cancelled. */
  pickFolder(title: string): Promise<string | null>;
  /** The user's ffmpeg: where it is and which of its encoders work. */
  ffmpeg: FfmpegService;
  emit: EmitEvent;
  /** The osu! API (`osuApi.*`). */
  osuApi: OsuApiService;
  /** The app window's full screen (`window.*`); false and nothing while there is no window. */
  isFullScreen(): boolean;
  setFullScreen(on: boolean): void;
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
  'library.beatmapSetManifest',
  'library.skinManifest',
  'library.listReplays',
  'library.import',
  'library.delete',
  'shell.showItem',
  'shell.openLibraryFolder',
  'library.move',
  'library.resetLocation',
  'pp.difficulty',
  'pp.play',
  // Style profiles and their files are kept in the library folder.
  'profiles.list',
  'profiles.get',
  'profiles.save',
  'profiles.rename',
  'profiles.duplicate',
  'profiles.delete',
  'profiles.exportFile',
  'profiles.previewImport',
  'profiles.import',
  // So are the files of the elements the user adds.
  'assets.list',
  'dialog.pickAsset',
  'assets.removeUnused',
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

/** Whether `folder` is an existing folder. */
async function isFolder(folder: string): Promise<boolean> {
  try {
    return (await stat(folder)).isDirectory();
  } catch {
    return false;
  }
}

/** The path of the folder `name` (`shell.openFolder`); null when there is none. */
async function knownFolder(context: HandlerContext, name: OpenableFolder): Promise<string | null> {
  if (name === 'cache') return context.cacheDir;
  const status = (await context.library.sources()).find((entry) => entry.source === name);
  return status?.path ?? null;
}

export function createHandlers(context: HandlerContext): IpcHandlers {
  const { library, libraryLocation } = context;
  const handlers: IpcHandlers = {
    'app.info': async () => ({ ...context.appInfo, dataDir: libraryLocation.path }),
    'library.listBeatmapSets': () => library.listBeatmapSets(),
    'library.listSkins': () => library.listSkins(),
    'library.beatmapSetManifest': ({ id }) => library.beatmapSetManifest(id),
    'library.skinManifest': ({ id }) => library.skinManifest(id),
    'library.listReplays': ({ beatmapMd5 }) => library.listReplays(beatmapMd5),
    'library.import': async ({ paths }) => {
      const results = await library.importPaths(paths);
      const kinds = changedKinds(results);
      // Sent once the library already holds the new items, so a page that
      // refreshes on the event lists them.
      if (kinds.length > 0) context.emit('library.changed', { kinds });
      return results;
    },
    'dialog.openImportFiles': () => context.showOpenDialog(IMPORT_DIALOG_OPTIONS),
    'sources.status': () => library.sources(),
    'sources.configure': (request) => library.configureSource(request),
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
    'dialog.pickFolder': ({ title }) => context.pickFolder(title),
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
    'library.checkMove': ({ target }) => libraryLocation.checkMove(target),
    'library.move': ({ target }) => libraryLocation.move(target),
    'library.resetLocation': () => libraryLocation.resetLocation(),
    'pp.difficulty': (request) => context.performance.difficulty(request),
    'pp.play': (request) => context.performance.play(request),
    'window.isFullScreen': async () => context.isFullScreen(),
    'window.setFullScreen': async ({ on }) => {
      context.setFullScreen(on);
      return null;
    },
    // Video export, storage and the render window (ExportChannels).
    ...createExportHandlers(context),
    // ffmpeg.
    'ffmpeg.status': () => context.ffmpeg.status(),
    'ffmpeg.configure': ({ path }) => context.ffmpeg.configure(path),
    'ffmpeg.testEncoders': () => context.ffmpeg.testEncoders(),
    'dialog.pickExecutable': async ({ title }) => {
      const [file] = await context.showOpenDialog(executableDialogOptions(title));
      return file ?? null;
    },
    // The osu! API (OsuApiChannels).
    ...createOsuApiHandlers(context),
    // Style profiles (ProfileChannels).
    ...createProfileHandlers(context),
    // The library's asset folder (AssetChannels).
    ...createAssetHandlers(context),
  };
  return refuseWhileMoving(handlers, () => libraryLocation.moving);
}
