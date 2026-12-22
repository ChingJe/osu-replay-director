/**
 * Builds the services and everything that stands on them: the handlers and the dispatcher, the
 * file server's options and the render window's keeper. Runs beside the main window's start, not
 * before it (see main.ts); what needs Electron comes in through {@link ServicesEnvironment}, so
 * this file imports none of it but types.
 */
import path from 'node:path';
import { createAppServices, isCacheDirFixed, isDataDirFixed } from '@ord/server';
import type { AppServices, Encryption } from '@ord/server';
import type { IpcChannel, IpcResult } from '@ord/core';
import type { BrowserWindow } from 'electron';
import type { AppLog } from '../app/app-log.ts';
import { isTestHooksBuild } from '../app/build-flags.ts';
import type { OrdRequestOptions } from '../app/protocol.ts';
import {
  DIALOG_FOLDERS_FILE,
  createDialogFolders,
  rememberingDialogs,
} from '../files/dialog-folders.ts';
import { BOOT_BACKGROUND_FILE } from '../files/boot-background.ts';
import { OUTPUT_FOLDERS_FILE, createOutputFolders } from '../files/output-folders.ts';
import { outsideOsu } from '../files/save-files.ts';
import { createDispatcher } from '../ipc/dispatcher.ts';
import type { Dispatch } from '../ipc/dispatcher.ts';
import { createRenderWindow } from '../windows/render-window.ts';
import { RenderWindowKeeper } from '../windows/render-window-keeper.ts';
import { isWorkerChannel } from '../windows/window-access.ts';
import { createHandlers } from './handlers.ts';
import type { HandlerContext } from './handlers.ts';

/** `createAppServices`' options, of which the environment gives some as they are. */
type ServiceOptions = Parameters<typeof createAppServices>[0];

/** What the services and the handlers take from the application that runs them. */
export interface ServicesEnvironment extends Pick<
  ServiceOptions,
  'fetch' | 'updateFetch' | 'emit' | 'defaultVideoFolder' | 'askLinks'
> {
  /** A packaged build, which ignores every test switch. */
  packaged: boolean;
  /** The command line runs: the pp of the whole library is not computed. */
  commandLine: boolean;
  /** The end-to-end tests hold the services back until they release them (never when packaged). */
  hold: boolean;
  dataDir: string;
  cacheDir: string;
  /** The application's settings folder. */
  settingsDir: string;
  logsFolder: string;
  /** The folder of the bundled main script, beside which the media workers are. */
  workerFolder: string;
  helperExecutable: string | null;
  builtinSkins: string;
  /** The built page's folder; null when a development server serves it. */
  webDist: string | null;
  appVersion: string;
  platform: string;
  encryption: Encryption;
  log: AppLog;
  trashItem: HandlerContext['trashItem'];
  /** Loads what makes the text of a new folder of styles (the bundle the style commands are in). */
  folderStarter: HandlerContext['folderStarter'];
  lookStarter: HandlerContext['lookStarter'];
  openFolder: HandlerContext['openFolder'];
  /** The system's file dialogs, over the main window when there is one. */
  dialogs: {
    open(options: Parameters<HandlerContext['showOpenDialog']>[0]): Promise<string[]>;
    save(options: Parameters<HandlerContext['showSaveDialog']>[0]): Promise<string | null>;
  };
  pickFolder: HandlerContext['pickFolder'];
  showInFolder: HandlerContext['showInFolder'];
  playVideo: HandlerContext['playVideo'];
  isFullScreen: HandlerContext['isFullScreen'];
  setFullScreen: HandlerContext['setFullScreen'];
  answerClose: HandlerContext['answerClose'];
  setBackground: HandlerContext['setBackground'];
  allowsNextJob(): boolean;
  /** What a render window is made with. */
  renderWindow: { preload: string; pageUrl: string; background: boolean };
  /** A quit has been committed to: no render window is made for it. */
  quitWaiting(): boolean;
  /** Called with the services as soon as they exist, before the rest is built (so a failure can end them). */
  onServices(services: AppServices): void;
  /** Called with the render window's keeper when there is one (not when tests stand in for the window). */
  onRenderWindows(keeper: RenderWindowKeeper<BrowserWindow>): void;
}

export interface BuiltServices {
  started: AppServices;
  dispatch: Dispatch;
  /** The options of the `ord://` file server. */
  files: OrdRequestOptions;
}

export async function buildServices(env: ServicesEnvironment): Promise<BuiltServices> {
  if (env.hold) {
    await new Promise<void>((release) => {
      (globalThis as { ordTestReleaseServices?: () => void }).ordTestReleaseServices = release;
    });
  }
  const started = await createAppServices({
    dataDir: env.dataDir,
    dataDirFixed: isDataDirFixed(),
    cacheDir: env.cacheDir,
    cacheDirFixed: isCacheDirFixed(),
    settingsDir: env.settingsDir,
    shellSettingsFiles: [DIALOG_FOLDERS_FILE, OUTPUT_FOLDERS_FILE, BOOT_BACKGROUND_FILE],
    helperExecutable: env.helperExecutable,
    builtinSkins: env.builtinSkins,
    webDist: env.webDist,
    // The test overrides of the osu! folders are for development builds only.
    pathOverrides: !env.packaged,
    appVersion: env.appVersion,
    encryption: env.encryption,
    defaultVideoFolder: env.defaultVideoFolder,
    // Bundled beside the main script (build.mjs).
    mediaWorker: path.join(env.workerFolder, 'media-inspect-worker.mjs'),
    indexWorker: path.join(env.workerFolder, 'media-index-worker.mjs'),
    // The measuring mode of exports: each export's timings go to the application's log folder.
    ...(process.env.ORD_EXPORT_PROFILE === '1' ? { exportProfileFolder: env.logsFolder } : {}),
    // Chromium's network stack, so that the system's proxy settings apply.
    fetch: env.fetch,
    // Only a packaged build looks for a newer version (see update-feed.ts).
    updateFetch: env.updateFetch,
    emit: env.emit,
    askLinks: env.askLinks,
    log: env.log,
  });
  env.onServices(started);
  // A command line export computes the pp of its own play only (when its video shows them),
  // not of the whole library.
  started.start({ libraryPerformance: !env.commandLine });

  // The tests count the bytes read through `ord://` (never in a packaged build).
  const counted: Record<string, number> = {};
  const counting = !env.packaged && process.env.ORD_TEST_COUNT_SERVED === '1';
  if (counting) (globalThis as { __ordServed?: Record<string, number> }).__ordServed = counted;
  const files: OrdRequestOptions = {
    roots: started.roots,
    listings: started.listings,
    onRejected: (url, reason) => console.warn(`Rejected ${url}: ${reason}`),
    ...(counting
      ? {
          onServed: (host: string, bytes: number) => {
            counted[host] = (counted[host] ?? 0) + bytes;
          },
        }
      : {}),
  };

  const { osuFolders } = started.local;
  // Each kind of file dialog opens in the folder it was last used in.
  const fileDialogs = rememberingDialogs(
    createDialogFolders(
      path.join(env.settingsDir, DIALOG_FOLDERS_FILE),
      {
        'export-thumbnail': env.defaultVideoFolder,
      },
      async (folder) => !(await osuFolders.contain(folder)),
    ),
    { open: env.dialogs.open, save: outsideOsu(env.dialogs.save, osuFolders) },
  );
  const handlers = createHandlers({
    warn: (message, error) => env.log.warn(message, error),
    log: env.log,
    library: started.library,
    libraryLocation: started.libraryLocation,
    trashItem: env.trashItem,
    openFolder: env.openFolder,
    cacheDir: env.cacheDir,
    performance: started.performance,
    ffmpeg: started.ffmpeg,
    osuApi: started.osuApi,
    pictures: started.pictures,
    exports: started.exports,
    storage: started.storage,
    layoutPresets: started.layoutPresets,
    stylePacks: started.stylePacks,
    drafts: started.drafts,
    styleFolders: started.styleFolders,
    folderStarter: env.folderStarter,
    lookStarter: env.lookStarter,
    projects: started.projects,
    assets: started.assets,
    peaks: started.peaks,
    imports: started.imports,
    mediaFiles: started.mediaFiles,
    assetUsage: (sha256, places) => started.assetUsage(sha256, places),
    settings: started.settings,
    updates: started.updates,
    captureEnabled: isTestHooksBuild(),
    appInfo: {
      version: env.appVersion,
      platform: env.platform,
      dataDir: env.dataDir,
      cacheDir: env.cacheDir,
    },
    showOpenDialog: fileDialogs.open,
    showSaveDialog: fileDialogs.save,
    pickFolder: env.pickFolder,
    showInFolder: env.showInFolder,
    playVideo: env.playVideo,
    outputFolders: createOutputFolders(path.join(env.settingsDir, OUTPUT_FOLDERS_FILE)),
    refuseNewFolder: () => osuFolders.refuseNewFolder(),
    isFullScreen: env.isFullScreen,
    setFullScreen: env.setFullScreen,
    answerClose: env.answerClose,
    setBackground: env.setBackground,
    // A changed library also starts computing the new items' pp.
    emit: started.emit,
    allowsNextJob: env.allowsNextJob,
  });
  const dispatch = createDispatcher(
    handlers,
    (error) => env.log.error('IPC handler failed:', error),
    (channel, error) => {
      // A cancelled job is the user's own doing.
      if (error.code !== 'CANCELLED') {
        env.log.write('warn', `Request ${channel} failed (${error.code}): ${error.message}`);
      }
    },
  );

  // End-to-end tests stand in for the render window from this process (see e2e/export.e2e.ts);
  // never in a packaged build, whatever its environment.
  const testWorker = !env.packaged && process.env.ORD_TEST_EXPORT_WORKER === '1';
  if (!testWorker) {
    const keeper = new RenderWindowKeeper<BrowserWindow>({
      create: () =>
        createRenderWindow({
          ...env.renderWindow,
          log: {
            note: (message) => env.log.note(message),
            warn: (message) => env.log.warn(message),
          },
        }),
      lost: () => {
        for (const item of started.exports.state().items) {
          if (item.state !== 'running' && item.state !== 'cancelling') continue;
          void started.exports
            .fail(item.id, 'The renderer stopped unexpectedly.')
            .catch((error: unknown) => console.error('Could not fail the export:', error));
        }
      },
      // The window keeps going away before it takes a job: the job it would take fails.
      gaveUp: () => {
        if (!env.allowsNextJob()) return;
        void started.exports
          .failNextQueued('The renderer could not start: it stopped several times in a row.')
          .catch((error: unknown) => console.error('Could not fail the export:', error));
      },
      warn: (message, error) => env.log.warn(message, error),
    });
    env.onRenderWindows(keeper);
    // No render window is made for a quit that is already on its way. (Nothing here waits, so no
    // other quit can arrive between the services' existing and this line.)
    if (!env.quitWaiting()) keeper.queueChanged(started.exports.state());
  }
  if (testWorker) {
    (globalThis as { ordTestExportWorker?: unknown }).ordTestExportWorker = (
      channel: IpcChannel,
      request: unknown,
    ): Promise<IpcResult<unknown>> =>
      isWorkerChannel(channel)
        ? dispatch(channel, request)
        : Promise.resolve({
            ok: false,
            error: { code: 'BAD_REQUEST', message: 'Not a worker channel.' },
          });
  }
  return { started, dispatch, files };
}
