/**
 * Everything the main process runs, built in one place (the desktop shell and the command line
 * use the same): the library and the local osu! installations, the .NET helper and the star
 * ratings and pp it computes, the osu! API, ffmpeg and the export queue, wired to each other and
 * to the events the shell sends. The shell keeps only what needs Electron (windows, dialogs, the
 * keychain, the `ord://` protocol).
 */

import { stat } from 'node:fs/promises';
import path from 'node:path';
import {
  CHOOSE_OSU_AGAIN,
  API_REFRESH_SETTING,
  OSU_API_REQUESTS_PER_MINUTE,
  isLinkKey,
  isUnfinishedItem,
  jobPlays,
  parseApiRefreshMs,
} from '@ord/core';
import type { AssetUsage, IpcEventName, IpcEvents, LibraryKind } from '@ord/core';
import { dataPaths, stylesDir } from './data-dir.ts';
import { isFolder } from './fs/is-folder.ts';
import { DirectoryListings } from './directory-listings.ts';
import { OrdError } from './errors.ts';
import { describeExportJob } from './export/describe-job.ts';
import { keysInQueueFiles, keysOfKeptJobs, queueFiles } from './export/newer-queue.ts';
import { ExportQueue, isRunningItem } from './export/queue.ts';
import { createFfmpegService } from './ffmpeg/detect.ts';
import type { FfmpegService } from './ffmpeg/detect.ts';
import { HelperClient } from './helper/client.ts';
import { ImportJobs } from './media/import-jobs.ts';
import { createMediaInspector } from './media/inspector.ts';
import type { MediaInspector } from './media/inspector.ts';
import { createMediaIndexer, mediaIndexDir } from './media/media-indexer.ts';
import { MediaService } from './media/media-service.ts';
import type { MediaIndexer } from './media/media-indexer.ts';
import { PeaksStore, mediaPeaksDir } from './media/peaks-store.ts';
import { nodeDetectHost } from './installs/detect.ts';
import { lazerCacheDir } from './installs/lazer/lazer-scan.ts';
import { LOCAL_SOURCES_FILE } from './installs/settings.ts';
import { leadsElsewhere } from './installs/library-places.ts';
import { CLEAR_OF_OSU } from './installs/osu-folders.ts';
import { knownSongsText } from './installs/known-songs.ts';
import { LocalSources } from './installs/sources.ts';
import { openLibrary } from './library/library.ts';
import { LibraryLocationService } from './library/library-location.ts';
import { APP_SETTINGS_FILE } from './library/library-setting.ts';
import { MOVE_RECORD_FILE } from './library/move-record.ts';
import { resolveLibraryDir } from './library/library-entry.ts';
import type { EntryOptions } from './library/library-entry.ts';
import { anyLibraryFolder } from './library/library-use.ts';
import type { LibraryService } from './library/library.ts';
import { resolveOrdUrl } from './ord-url.ts';
import type { OrdRoots } from './ord-url.ts';
import { KnownPlayers } from './osu-api/known-players.ts';
import { PictureStore } from './osu-api/pictures.ts';
import { ApiCache } from './osu-api/cache.ts';
import { OsuApiClient } from './osu-api/client.ts';
import type { OsuApiService } from './osu-api/client.ts';
import type { FetchLike } from './net/http.ts';
import { EncryptedFileCredentialStore } from './osu-api/credentials.ts';
import type { Encryption } from './osu-api/credentials.ts';
import { RateLimiter } from './osu-api/rate-limit.ts';
import { withPerformance } from './performance/library-hook.ts';
import { PerformanceService, performanceCacheFile } from './performance/service.ts';
import { AssetLibrary } from './assets/asset-library.ts';
import { assetUsage } from './assets/asset-usage.ts';
import { LayoutPresetService } from './layout-presets/service.ts';
import { AppliedStore } from './style-folders/applied-store.ts';
import { StyleLinkService } from './style-folders/links.ts';
import { sweepDrafts } from './style-folders/draft-sweep.ts';
import { DraftStore } from './style-packs/drafts.ts';
import { StylePackService } from './style-packs/service.ts';
import { ProjectService } from './projects/service.ts';
import { WebsitePictures } from './projects/website-pictures.ts';
import { tidySettingsFolder } from './settings/folder-tidy.ts';
import { PORTABLE_SETTINGS_FILE, SettingsStore } from './settings/store.ts';
import { createUpdateService, updateCheckEnabled } from './settings/update-check.ts';
import type { UpdateService } from './settings/update-check.ts';
import { apiCacheDir, createStorageService, picturesDir } from './storage-usage.ts';
import type { StorageService } from './storage-usage.ts';

export interface AppServicesOptions {
  /**
   * The default library folder (`resolveDataDir`); the folder used is the one the user moved
   * the library to, if any (see `library/library-location.ts`).
   */
  dataDir: string;
  /** `dataDir` is fixed by `ORD_DATA_DIR` (`isDataDirFixed`): the library cannot move. */
  dataDirFixed?: boolean;
  /** The cache folder (`resolveCacheDir`): local installations' indexes, the API cache, export temp files. */
  cacheDir: string;
  cacheDirFixed?: boolean;
  /** The application's settings folder (Electron's `userData`): local sources, ffmpeg, credentials, the queue. */
  settingsDir: string;
  /**
   * Names of the files the shell itself writes in `settingsDir`, so that the leftovers of those
   * writes are tidied too.
   */
  shellSettingsFiles?: readonly string[];
  /** The .NET helper's executable; null when there is no build for this platform. */
  helperExecutable: string | null;
  /** The built-in skins' folder. */
  builtinSkins: string;
  /** The built page served under `ord://app/`; null when a development server serves it. */
  webDist?: string | null;
  /** Whether the test overrides of the osu! folders apply (development builds only). */
  pathOverrides: boolean;
  /** The application's version, written to the files it exports. */
  appVersion: string;
  /** The keychain (Electron's `safeStorage`). */
  encryption: Encryption;
  askLinks?: EntryOptions['askLinks'];
  /** `<Videos>/osu-replay-director`. */
  defaultVideoFolder: string;
  /** The script of the worker thread that inspects media files (`media/inspect-worker.ts`, bundled). */
  mediaWorker: string | URL;
  /** The script of the worker thread that makes media indexes (`media/index-worker.ts`, bundled). */
  indexWorker: string | URL;
  /**
   * The measuring mode of exports (`ORD_EXPORT_PROFILE=1`): the folder each export's profile is
   * written to. Off when absent.
   */
  exportProfileFolder?: string;
  fetch: FetchLike;
  /**
   * What the check for a newer version sends its request with: `fetch` when absent, no request at
   * all when null (a development build has no release to compare with).
   */
  updateFetch?: FetchLike | null | undefined;
  /** Sends an event to the page (and `exportWorker.wake` to the render window). */
  emit<E extends IpcEventName>(event: E, payload: IpcEvents[E]): void;
  log: {
    info(message: string): void;
    /** Information the log file keeps (`info` stays on the console): one line per step of an export. */
    note(message: string): void;
    warn(message: string, error?: unknown): void;
    error(message: string, error?: unknown): void;
  };
}

export interface AppServices {
  library: LibraryService;
  /** Where the library folder is, and moving it. */
  libraryLocation: LibraryLocationService;
  local: LocalSources;
  helper: HelperClient;
  /** Directory listings of `ord://` lookups; cleared whenever the library changes. */
  listings: DirectoryListings;
  /** The folders `ord://` URLs are served from. */
  roots: OrdRoots;
  /** Star ratings and pp, computed by the helper in the background and kept in the cache folder. */
  performance: PerformanceService;
  osuApi: OsuApiService;
  /** The website's pictures (profile pictures, covers, badges), downloaded from its image hosts (`osuApi.pictures`). */
  pictures: PictureStore;
  /** The website pictures projects keep, in the library (`projects.keepPictures`). */
  websitePictures: WebsitePictures;
  /** The players the API cache holds, to fill a clip from one (`osuApi.knownPlayers`). */
  knownPlayers: KnownPlayers;
  ffmpeg: FfmpegService;
  /** Reads the structure of media files in a worker thread and judges them with the user's ffmpeg. */
  media: MediaInspector;
  /** Makes the indexes of the media files of the asset folder (`ord://media-index/`). */
  mediaIndexer: MediaIndexer;
  /** Keeps the waveform peaks of media files (`ord://media-peaks/`). */
  peaks: PeaksStore;
  /** The files being brought into the library (copied, converted or linked). */
  imports: ImportJobs;
  /** What importing a file would do, and how the files the library points to are now (`media.*`). */
  mediaFiles: MediaService;
  exports: ExportQueue;
  /** The osu! API's answers on disk; the one instance the API client and `storage` share. */
  apiCache: ApiCache;
  /** What the application stores on disk, and its clean-ups (`storage.*`). */
  storage: StorageService;
  /** The layout presets of the library (`layoutPresets.*`). */
  layoutPresets: LayoutPresetService;
  /** The installed style packs (`stylePacks.*`). */
  stylePacks: StylePackService;
  /** The drafts of the folders of styles being edited, kept in the library like installed packs. */
  drafts: DraftStore;
  /** The folders of styles being edited and watched (`styleFolders.*`). */
  styleFolders: StyleLinkService;
  /** The studio's projects (`projects.*`). */
  projects: ProjectService;
  /** The files of the elements the user adds (`assets.*`). */
  assets: AssetLibrary;
  /** Who uses the files of the asset folder (`assets.usage`). */
  assetUsage(sha256: readonly string[] | null, places: boolean): Promise<AssetUsage[]>;
  /** The settings: the portable ones in the library folder, those of this computer beside it. */
  settings: SettingsStore;
  /** The check for a newer version (`updates.*`). */
  updates: UpdateService;
  /**
   * Sends an event to the page, as `options.emit`; a changed library also starts computing what
   * its new items need (the handlers send their events through it).
   */
  emit<E extends IpcEventName>(event: E, payload: IpcEvents[E]): void;
  /**
   * Starts the background work: reading the local installations and, unless `libraryPerformance`
   * is false, computing the pp of the whole library (now and whenever it changes). A command
   * line export passes false: it asks for the pp of its own play only, when its video shows them.
   */
  start(options?: { readonly libraryPerformance?: boolean }): void;
  /** Ends everything for quitting: cancels the running export, scans, pp and the helper. */
  close(): Promise<void>;
}

/** The files of the application's settings folder. */
const SETTINGS_FILES = Object.freeze({
  localSources: LOCAL_SOURCES_FILE,
  ffmpeg: 'ffmpeg.json',
  credentials: 'osu-api-credentials.json',
  exportQueue: 'export-queue.json',
  machineSettings: 'machine-settings.json',
  updateCheck: 'update-check.json',
});

/** The osu! API's longest wait for its rate limit before failing, ms. */
const API_MAX_WAIT_MS = 60_000;
/** Builds and wires the services; nothing starts until `start`. */
export async function createAppServices(options: AppServicesOptions): Promise<AppServices> {
  const { cacheDir, settingsDir, log } = options;
  const settingsFile = (name: keyof typeof SETTINGS_FILES) =>
    path.join(settingsDir, SETTINGS_FILES[name]);
  const listings = new DirectoryListings();

  /** Whether the library's pp are computed in the background (`start`'s choice). */
  let libraryPerformance = true;
  /** Tells the page that lists changed, and computes what the new items need. */
  const libraryChanged = (kinds: LibraryKind[]) => {
    options.emit('library.changed', { kinds });
    if (libraryPerformance && (kinds.includes('songs') || kinds.includes('replays'))) {
      performance.update();
    }
  };
  const emit = <E extends IpcEventName>(event: E, payload: IpcEvents[E]) => {
    if (event === 'library.changed')
      libraryChanged((payload as IpcEvents['library.changed']).kinds);
    else options.emit(event, payload);
  };

  // The local osu! installations, read (never written) in the background. The helper reads
  // osu!lazer's database; it starts at its first use.
  const helper = new HelperClient({
    executable: options.helperExecutable,
    cacheDir: lazerCacheDir(cacheDir),
    log: (message) => log.info(`[helper] ${message}`),
  });
  const local = new LocalSources({
    settingsFile: settingsFile('localSources'),
    cacheDir,
    helper,
    host: nodeDetectHost({ pathOverrides: options.pathOverrides }),
    warn: (message, error) => log.warn(message, error),
    onStatus: (statuses) => emit('sources.changed', { statuses }),
    onProgress: (source, progress) => emit('library.scanProgress', { source, ...progress }),
    onChange: (kinds) => libraryChanged(kinds),
    openLibrary: () => libraryLocation.path,
    onFoldersChange: () => libraryLocation.osuFoldersChanged(),
  });
  const appSettings = path.join(settingsDir, APP_SETTINGS_FILE);
  const fixed = options.dataDirFixed ?? false;
  let osuAt = '';
  const inOsu = async (folder: string): Promise<boolean> => {
    if (!(await local.osuFolders.contain(folder))) return false;
    const songs = await local.osuFolders.knownSongsAt(folder);
    osuAt = songs === null ? 'an osu! folder' : knownSongsText(songs);
    return true;
  };
  for (const [named, inside, variable] of [
    [fixed, () => anyLibraryFolder(options.dataDir, inOsu), 'ORD_DATA_DIR'],
    [options.cacheDirFixed ?? false, () => inOsu(cacheDir), 'ORD_CACHE_DIR'],
  ] as const) {
    if (named && (await inside())) {
      throw new OrdError(
        'BAD_REQUEST',
        `The folder ${variable} names is inside ${osuAt}, which is never written to. Name another folder.`,
      );
    }
  }
  const newCache =
    options.cacheDirFixed && !(await isFolder(path.dirname(lazerCacheDir(cacheDir))));
  if (newCache && (await local.osuFolders.mustChooseAgain())) {
    throw new OrdError(
      'BAD_REQUEST',
      `The folder ORD_CACHE_DIR names is not used yet. ${CHOOSE_OSU_AGAIN} Start the app without ORD_CACHE_DIR to do so.`,
    );
  }
  const entry: EntryOptions = {
    settingsFile: appSettings,
    defaultDir: options.dataDir,
    fixed,
    // Looking for osu! would hold up every start with the application's own folder.
    lookForOsu: async (places) =>
      places[0]!.folder === options.dataDir && !leadsElsewhere(places)
        ? CLEAR_OF_OSU
        : local.osuFolders.look(places),
    askLinks: options.askLinks,
    tellWait: (wait) => options.emit('library.linkWait', { wait }),
    memory: { confirmed: [], passedOver: null },
    warn: (message, error) => log.warn(message, error),
  };
  const paths = dataPaths(await resolveLibraryDir(entry));
  // Updated in place when the library moves: `ord://`, pp and the storage usage read them.
  const roots: OrdRoots = {
    songs: paths.songs,
    skins: paths.skins,
    replays: paths.replays,
    assets: paths.assets,
    pictures: picturesDir(cacheDir),
    websitePictures: paths.websitePictures,
    styles: stylesDir(settingsDir),
    styleDrafts: paths.styleDrafts,
    builtinSkins: options.builtinSkins,
    app: options.webDist ?? null,
    local,
    importedUnavailable: () => libraryLocation.moving,
  };
  const performance = new PerformanceService({
    helper,
    cacheFile: performanceCacheFile(cacheDir),
    resolveFile: async (url) => {
      const resolution = await resolveOrdUrl(url, roots, listings);
      return resolution.ok ? resolution.filePath : null;
    },
    onProgress: (progress) => options.emit('library.ppProgress', progress),
    onChange: (kinds) => options.emit('library.changed', { kinds }),
    log: (message, error) => log.warn(message, error),
  });
  const library = withPerformance(
    await openLibrary({
      paths,
      cacheDir,
      builtinSkins: options.builtinSkins,
      onChange: () => listings.clear(),
      local,
      refuseWrites: (kinds) => libraryLocation.refuseWrites([...kinds, 'scratch']),
      logger: log,
    }),
    performance,
  );
  const libraryLocation = new LibraryLocationService({
    ...entry,
    library,
    cacheDir,
    overlapsOsu: (folder) => local.osuFolders.overlap(folder),
    knownSongsAt: (folder) => local.osuFolders.knownSongsAt(folder),
    osuFolderIn: (folder) => local.osuFolders.foundIn(folder),
    mustChooseOsu: () => local.osuFolders.mustChooseAgain(),
    onProblem: (problem) => emit('library.problemChanged', { problem }),
    importRunning: () => imports.running > 0,
    exportsUnfinished: () => exports.unfinished,
    exportsBusy: () => exports.busy,
    onSettled: () => exports.libraryReady(),
    onSwitch: (moved, kind) => {
      Object.assign(roots, {
        songs: moved.songs,
        skins: moved.skins,
        replays: moved.replays,
        assets: moved.assets,
        websitePictures: moved.websitePictures,
        styleDrafts: moved.styleDrafts,
      });
      listings.clear();
      // Another library has other projects and other drafts; a moved one has all of its own.
      if (kind === 'use') void styleFolders.endAll();
    },
    onProgress: (progress) => emit('library.moveProgress', progress),
    pauseBackground: () => performance.pause(),
    writesEnded: () => websitePictures.idle(),
  });

  // One cache: what "Clear the API cache" deletes is what the client reads.
  // How long rankings are kept is a setting of this computer, read each time an entry is looked at
  // (`settings` is made below; the cache is not asked before the app runs).
  const apiCache = new ApiCache({
    folder: apiCacheDir(cacheDir),
    refreshMs: async () =>
      parseApiRefreshMs((await settings.read(true)).machine?.[API_REFRESH_SETTING]),
  });
  // The osu! API, when the user has set it up; the keychain is asked only when it is needed.
  const osuApi = new OsuApiClient({
    credentials: new EncryptedFileCredentialStore({
      file: settingsFile('credentials'),
      encryption: options.encryption,
    }),
    cache: apiCache,
    limiter: new RateLimiter({
      perMinute: OSU_API_REQUESTS_PER_MINUTE,
      maxWaitMs: API_MAX_WAIT_MS,
    }),
    fetch: options.fetch,
    log: (message) => log.warn(`[osu! API] ${message}`),
  });
  osuApi.onStatus((status) => emit('osuApi.changed', status));
  const pictures = new PictureStore({
    folder: roots.pictures,
    cache: apiCache,
    fetch: options.fetch,
    log: (message) => log.warn(`[osu! API] ${message}`),
  });
  const websitePictures = new WebsitePictures({
    folder: () => dataPaths(libraryLocation.path).websitePictures,
    pictures,
    refuseWrites: async () => {
      // A move copies what is there when it begins: what came later would be left behind.
      if (libraryLocation.moving) {
        throw new OrdError('LIBRARY_MOVING', 'The library is being moved; try again afterwards.');
      }
      await libraryLocation.refuseWrites(['websitePictures']);
    },
  });
  // The user's own ffmpeg (never shipped with the app), for exports with hardware encoders.
  const ffmpeg = createFfmpegService({ settingsFile: settingsFile('ffmpeg') });
  const media = createMediaInspector({ workerFile: options.mediaWorker });
  // The indexes of the media files that windows read by range: made on first use, kept in the cache.
  const mediaIndexer = createMediaIndexer({
    folder: mediaIndexDir(cacheDir),
    resolveFile: async (key) => {
      const resolution = await resolveOrdUrl(`ord://asset/${key}`, roots, listings);
      return resolution.ok ? resolution.filePath : null;
    },
    workerFile: options.indexWorker,
  });
  const peaks = new PeaksStore({
    folder: mediaPeaksDir(cacheDir),
    indexFile: async (key) => {
      await mediaIndexer.ensure(key);
      return mediaIndexer.fileOf(key);
    },
  });
  roots.mediaPeaks = mediaPeaksDir(cacheDir);
  roots.mediaIndex = {
    folder: mediaIndexDir(cacheDir),
    ensure: (key) => mediaIndexer.ensure(key),
  };
  // Counts the writes to what may name a file of the asset folder.
  let usesChanged = 0;
  const exports = await ExportQueue.open({
    file: settingsFile('exportQueue'),
    defaultFolder: options.defaultVideoFolder,
    tempFolder: path.join(cacheDir, 'export-temp'),
    describe: (job) => describeExportJob(library, job, Date.now()),
    knownSongsAt: (folder) => local.osuFolders.knownSongsAt(folder),
    overlapsOsu: (folder) => local.osuFolders.overlap(folder),
    libraryMoving: () => libraryLocation.moving,
    ffmpeg: () => ffmpeg.status(),
    onChange: (state) => {
      usesChanged++;
      emit('export.changed', state);
    },
    onProgress: (id, progress) => emit('export.progress', { id, progress }),
    wake: () => emit('exportWorker.wake', {}),
    warn: (message, error) => log.warn(message, error),
    note: (message) => log.note(message),
    ...(options.exportProfileFolder === undefined
      ? {}
      : { profile: { folder: options.exportProfileFolder, info: (message) => log.info(message) } }),
  });
  const storage = createStorageService({ paths: roots, apiCache, exports });
  /** The hashes of the pictures the export queue names, waiting and running jobs included. */
  const queuedPictures = async (): Promise<string[]> => [
    ...(await keysInQueueFiles(settingsFile('exportQueue'))),
    ...exports
      .state()
      .items.filter(isUnfinishedItem)
      .flatMap((item) => jobPlays(item.job).all())
      .flatMap(({ online }) => [
        ...(online?.avatars ?? []).map((avatar) => avatar.sha256),
        ...(online?.pictures ?? []).map((picture) => picture.sha256),
      ]),
  ];
  // Pictures long unused, but those a job in the queue draws.
  void pictures
    .prune(queuedPictures)
    .catch((error: unknown) => log.warn('The pictures could not be tidied.', error));
  const settings = new SettingsStore({
    portableFile: () => path.join(libraryLocation.path, PORTABLE_SETTINGS_FILE),
    refuseWrites: () => libraryLocation.refuseWrites(['root']),
    machineFile: settingsFile('machineSettings'),
    onWritten: () => usesChanged++,
    warn: (message, error) => log.warn(message, error),
  });
  const updates = createUpdateService({
    file: settingsFile('updateCheck'),
    currentVersion: options.appVersion,
    // The switch is a setting of this computer; `peek` leaves a damaged file where it is.
    enabled: async () => updateCheckEnabled((await settings.read(true)).machine),
    fetch: options.updateFetch === undefined ? options.fetch : options.updateFetch,
    log: (message, error) => log.warn(message, error),
  });
  // The files of the elements the user adds: kept while a layout preset, a project, the settings or a
  // queued job uses them.
  const assets = new AssetLibrary({
    folder: () => roots.assets,
    refuseWrites: () => libraryLocation.refuseWrites(['assets']),
    warn: (message, error) => log.warn(message, error),
    // What was made for a linked file is no longer right when its link is removed or points elsewhere.
    forgetCaches: async (key) => {
      await Promise.all([mediaIndexer.forget(key), peaks.forget(key)]);
    },
    // The movies and sounds are read by the worker threads, never by the main process.
    media: {
      inspect: (file) => media.inspect(file),
      index: (file, key, keep) =>
        keep ? mediaIndexer.ensure(key, file) : mediaIndexer.verify(file),
    },
    usesChanged: () => usesChanged,
    inUse: async () => [
      ...(await layoutPresets.assetHashes()),
      ...(await projects.assetHashes()),
      ...(await settings.hashes()),
      ...(await settings.copies()).flatMap((copy) => [...copy.keys]),
      ...(await keysInQueueFiles(settingsFile('exportQueue'))),
      // A finished item no longer keeps its job, so what it drew is not held for it.
      ...exports
        .state()
        .items.filter(isUnfinishedItem)
        .flatMap((item) => item.job.look.assets.map((asset) => asset.sha256)),
    ],
    // What a render under way reads must not be moved to the trash.
    reading: () =>
      exports
        .state()
        .items.filter(isUnfinishedItem)
        .filter(isRunningItem)
        .flatMap((item) => item.job.look.assets.map((asset) => asset.sha256)),
  });
  const imports = new ImportJobs({
    assets,
    folder: () => roots.assets,
    inspector: media,
    ffmpeg,
    progress: (progress) => emit('media.importProgress', progress),
    done: (done) => emit('media.importDone', done),
    warn: (message, error) => log.warn(message, error),
  });
  roots.links = { resolve: (key) => assets.resolveLinked(key) };
  const mediaFiles = new MediaService({
    assets,
    inspector: media,
    ffmpeg,
    folder: () => roots.assets,
    resolveFile: async (url) => {
      const resolution = await resolveOrdUrl(url, roots, listings);
      return resolution.ok ? resolution.filePath : null;
    },
    warn: (message) => log.warn(message),
    indexed: (key) =>
      stat(mediaIndexer.fileOf(key)).then(
        () => true,
        () => false,
      ),
  });
  // Temporary files an earlier run left in the asset folder, of any age: only one instance runs
  // and no import can have begun yet, so none of them is in use.
  void assets
    .removeAllTemporaries()
    .catch((error: unknown) => log.warn('The asset folder could not be tidied.', error));
  // Names and records of files that have been gone from the folder for a month.
  void assets
    .forgetLongMissing()
    .catch((error: unknown) =>
      log.warn('Old records of the asset folder were not forgotten.', error),
    );
  const projects = new ProjectService({
    libraryDir: () => libraryLocation.path,
    refuseWrites: (places) => libraryLocation.refuseWrites(places),
    assets,
    websitePictures,
    library,
    resolveFile: async (url) => {
      const resolution = await resolveOrdUrl(url, roots, listings);
      return resolution.ok ? resolution.filePath : null;
    },
    appVersion: options.appVersion,
    onChange: () => {
      usesChanged++;
      emit('projects.changed', {});
    },
    warn: (message, error) => log.warn(message, error),
  });
  const stylePacks = new StylePackService({
    folder: () => stylesDir(settingsDir),
    onChange: () => emit('stylePacks.changed', {}),
    warn: (message, error) => log.warn(message, error),
  });
  const drafts = new DraftStore({
    folder: () => dataPaths(libraryLocation.path).styleDrafts,
    warn: (message, error) => log.warn(message, error),
  });
  const appliedLooks = new AppliedStore({
    folder: () => dataPaths(libraryLocation.path).styleDrafts,
    warn: (message, error) => log.warn(message, error),
  });
  const styleFolders = new StyleLinkService({
    drafts,
    applied: appliedLooks,
    appVersion: options.appVersion,
    emit: (state) => emit('styleFolders.changed', state),
    refuseWrite: (folder) => local.osuFolders.refuse(folder),
    suspended: async () =>
      libraryLocation.moving || !(await libraryLocation.writable('styleDrafts')),
    warn: (message, error) => log.warn(message, error),
  });
  const layoutPresets = new LayoutPresetService({
    stylePacks,
    drafts,
    assets,
    libraryDir: () => libraryLocation.path,
    refuseWrites: (places) => libraryLocation.refuseWrites(places),
    skins: () => library.listSkins(),
    ffmpegReady: async () => (await ffmpeg.status()).found,
    onChange: () => {
      usesChanged++;
      emit('layoutPresets.changed', {});
    },
    warn: (message, error) => log.warn(message, error),
  });

  return {
    library,
    libraryLocation,
    local,
    helper,
    listings,
    roots,
    performance,
    osuApi,
    pictures,
    websitePictures,
    knownPlayers: new KnownPlayers({
      cache: apiCache,
      pictures,
      keptPictures: websitePictures,
      assets,
    }),
    ffmpeg,
    media,
    mediaIndexer,
    peaks,
    imports,
    mediaFiles,
    exports,
    apiCache,
    storage,
    layoutPresets,
    stylePacks,
    drafts,
    styleFolders,
    projects,
    assets,
    assetUsage: (sha256, places) =>
      assetUsage(
        {
          projects: () => projects.fileUses(),
          layoutPresets: () => layoutPresets.fileUses(),
          unreadable: async () => [
            ...(await projects.unreadableUses()),
            ...(await layoutPresets.unreadableUses()),
            await settings.hashes(),
          ],
          unsure: () => assets.whyNotCleaned(),
          queuedJobs: () =>
            exports
              .state()
              .items.filter(isUnfinishedItem)
              .map((item) => item.job.look.assets.map((asset) => asset.sha256)),
          keptJobs: () => {
            const ids = new Set(exports.state().items.map((item) => item.id));
            return keysOfKeptJobs(settingsFile('exportQueue'), ids);
          },
          copies: async () => ({
            projects: await projects.copyUses(),
            layoutPresets: await layoutPresets.copyUses(),
            settings: await settings.copies(),
          }),
          places: (kind, id, hashes) =>
            kind === 'project' ? projects.placesOf(id, hashes) : layoutPresets.placesOf(id, hashes),
          alsoNamed: async (key) => {
            const own = isLinkKey(key) ? await assets.links.link(key) : null;
            return own?.copy != null && own.copyShared !== true ? [own.copy] : [];
          },
        },
        sha256,
        places,
      ),
    settings,
    updates,
    emit,
    start(startOptions) {
      libraryPerformance = startOptions?.libraryPerformance ?? true;
      // Computes what the cache lacks; scans and imports start it again (libraryChanged).
      if (libraryPerformance) performance.update();
      void libraryLocation.removeLeftover();
      void tidySettingsFolder({
        folder: settingsDir,
        files: [
          ...Object.values(SETTINGS_FILES),
          APP_SETTINGS_FILE,
          MOVE_RECORD_FILE,
          ...(options.shellSettingsFiles ?? []),
        ],
        keepEveryCopyOf: [SETTINGS_FILES.exportQueue],
        now: Date.now(),
        warn: (message, error) => log.warn(message, error),
      });
      void stylePacks
        .removeStaleTemporaries()
        .catch((error: unknown) => log.warn('The style packs folder could not be tidied.', error));
      // The drafts that nothing names any more, once they have been unused for a week.
      const library = dataPaths(libraryLocation.path);
      void sweepDrafts({
        drafts,
        applied: appliedLooks,
        projectFile: (id) => path.join(library.projects, `${id}.json`),
        scanFolders: [library.projects, library.layoutPresets],
        scanFiles: () => queueFiles(settingsFile('exportQueue')),
        now: Date.now(),
        warn: (message, error) => log.warn(message, error),
      });
      // Kept pictures long unused; none is deleted while a project cannot be read.
      void libraryLocation
        .writable('websitePictures')
        .then((writable) =>
          writable
            ? websitePictures.prune(async () => {
                if ((await projects.list()).some((entry) => entry.meta === null)) {
                  throw new Error('a project cannot be read');
                }
                return [...(await projects.assetHashes()), ...(await queuedPictures())];
              })
            : 0,
        )
        .catch((error: unknown) => log.warn('The kept pictures could not be tidied.', error));
      // Temporary files of writes a crash cut short.
      void projects
        .removeStaleTemporaries()
        .catch((error: unknown) => log.warn('The projects folder could not be tidied.', error));
      // Lists the cached indexes at once; the scans that update them go on in the background.
      local.start().catch((error: unknown) => log.error('Reading osu! failed:', error));
    },
    async close() {
      // The background computation stops (and saves what it computed) before the helper ends.
      const helperDone = performance.close().then(
        () => helper.close(),
        () => helper.close(),
      );
      // Writes of projects and settings that were asked for end first.
      await Promise.allSettled([
        imports.close(),
        exports.close(),
        media.close(),
        mediaIndexer.close(),
        local.close(),
        helperDone,
        projects.idle(),
        settings.idle(),
        styleFolders.close(),
      ]);
    },
  };
}
