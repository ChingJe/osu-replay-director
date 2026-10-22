/**
 * Everything the main process runs, built in one place (the desktop shell and the command line
 * use the same): the library and the local osu! installations, the .NET helper, the osu! API,
 * ffmpeg and the export queue, wired to each other and to the events the shell sends. The shell
 * keeps only what needs Electron (windows, dialogs, the keychain, the `ord://` protocol).
 */

import { execFile } from 'node:child_process';
import path from 'node:path';
import { OSU_API_REQUESTS_PER_MINUTE } from '@ord/core';
import type { IpcEventName, IpcEvents } from '@ord/core';
import { dataPaths } from './data-dir.ts';
import { DirectoryListings } from './directory-listings.ts';
import { describeExportJob } from './export/describe-job.ts';
import { ExportQueue } from './export/queue.ts';
import { createFfmpegService } from './ffmpeg/detect.ts';
import type { FfmpegService, RunProgram } from './ffmpeg/detect.ts';
import { HelperClient } from './helper/client.ts';
import { nodeDetectHost } from './installs/detect.ts';
import { lazerCacheDir } from './installs/lazer/lazer-scan.ts';
import { LocalSources } from './installs/sources.ts';
import { openLibrary } from './library.ts';
import type { LibraryService } from './library.ts';
import { ApiCache } from './osu-api/cache.ts';
import { OsuApiClient } from './osu-api/client.ts';
import type { FetchLike, OsuApiService } from './osu-api/client.ts';
import { EncryptedFileCredentialStore } from './osu-api/credentials.ts';
import type { Encryption } from './osu-api/credentials.ts';
import { RateLimiter } from './osu-api/rate-limit.ts';
import { apiCacheDir } from './storage-usage.ts';

export interface AppServicesOptions {
  /** The library folder (`resolveDataDir`). */
  dataDir: string;
  /** The cache folder (`resolveCacheDir`): local installations' indexes, the API cache, export temp files. */
  cacheDir: string;
  /** The application's settings folder (Electron's `userData`): local sources, ffmpeg, credentials, the queue. */
  settingsDir: string;
  /** The .NET helper's executable; null when there is no build for this platform. */
  helperExecutable: string | null;
  /** The built-in skins' folder. */
  builtinSkins: string;
  /** Whether the test overrides of the osu! folders apply (development builds only). */
  pathOverrides: boolean;
  /** The keychain (Electron's `safeStorage`). */
  encryption: Encryption;
  /** `<Videos>/osu-replay-director`. */
  defaultVideoFolder: string;
  fetch: FetchLike;
  /** Sends an event to the page (and `exportWorker.wake` to the render window). */
  emit<E extends IpcEventName>(event: E, payload: IpcEvents[E]): void;
  log: {
    info(message: string): void;
    warn(message: string, error?: unknown): void;
    error(message: string, error?: unknown): void;
  };
}

export interface AppServices {
  library: LibraryService;
  local: LocalSources;
  helper: HelperClient;
  /** Directory listings of `ord://` lookups; cleared whenever the library changes. */
  listings: DirectoryListings;
  osuApi: OsuApiService;
  ffmpeg: FfmpegService;
  exports: ExportQueue;
  /** Starts the background work (reading the local installations). */
  start(): void;
  /** Ends everything for quitting: cancels the running export, scans and the helper. */
  close(): Promise<void>;
}

/** The files of the application's settings folder. */
const SETTINGS_FILES = Object.freeze({
  localSources: 'local-sources.json',
  ffmpeg: 'ffmpeg.json',
  credentials: 'osu-api-credentials.json',
  exportQueue: 'export-queue.json',
});

/** The osu! API's longest wait for its rate limit before failing, ms. */
const API_MAX_WAIT_MS = 60_000;
/** The largest output read from a program run to inspect it (`ffmpeg -encoders` is ~10 kB). */
const RUN_MAX_BUFFER = 4 * 1024 * 1024;

/** Runs a program without a shell and collects its output; never rejects for a failed run. */
const runProgram: RunProgram = (file, args, { timeoutMs }) =>
  new Promise((resolve) => {
    execFile(
      file,
      [...args],
      { timeout: timeoutMs, windowsHide: true, maxBuffer: RUN_MAX_BUFFER, encoding: 'utf8' },
      (error, stdout, stderr) => {
        const code = error === null ? 0 : typeof error.code === 'number' ? error.code : null;
        resolve({ code, stdout, stderr });
      },
    );
  });

/**
 * `create()`'s object, made on first use: each property is read from it then. A service that
 * cannot be made fails the calls that need it instead of the application's start.
 */
function onFirstUse<T extends object>(create: () => T): T {
  let target: T | null = null;
  return new Proxy({} as T, {
    get(_object, property) {
      target ??= create();
      const value = Reflect.get(target, property) as unknown;
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

/** Builds and wires the services; nothing starts until `start`. */
export async function createAppServices(options: AppServicesOptions): Promise<AppServices> {
  const { cacheDir, settingsDir, emit, log } = options;
  const settingsFile = (name: keyof typeof SETTINGS_FILES) =>
    path.join(settingsDir, SETTINGS_FILES[name]);
  const listings = new DirectoryListings();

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
    onChange: (kinds) => emit('library.changed', { kinds }),
  });
  const library = await openLibrary({
    paths: dataPaths(options.dataDir),
    builtinSkins: options.builtinSkins,
    onChange: () => listings.clear(),
    local,
    logger: log,
  });

  const osuApi = onFirstUse<OsuApiService>(
    () =>
      new OsuApiClient({
        credentials: new EncryptedFileCredentialStore({
          file: settingsFile('credentials'),
          encryption: options.encryption,
        }),
        cache: new ApiCache({ folder: apiCacheDir(cacheDir) }),
        limiter: new RateLimiter({
          perMinute: OSU_API_REQUESTS_PER_MINUTE,
          maxWaitMs: API_MAX_WAIT_MS,
        }),
        fetch: options.fetch,
        log: (message) => log.warn(`[osu! API] ${message}`),
      }),
  );
  const ffmpeg = onFirstUse<FfmpegService>(() =>
    createFfmpegService({ settingsFile: settingsFile('ffmpeg'), run: runProgram }),
  );
  const exports = await ExportQueue.open({
    file: settingsFile('exportQueue'),
    defaultFolder: options.defaultVideoFolder,
    tempFolder: path.join(cacheDir, 'export-temp'),
    describe: (job) => describeExportJob(library, job, Date.now()),
    ffmpeg: () => ffmpeg.status(),
    onChange: (state) => emit('export.changed', state),
    onProgress: (id, progress) => emit('export.progress', { id, progress }),
    wake: () => emit('exportWorker.wake', {}),
  });

  return {
    library,
    local,
    helper,
    listings,
    osuApi,
    ffmpeg,
    exports,
    start() {
      // Lists the cached indexes at once; the scans that update them go on in the background.
      local.start().catch((error: unknown) => log.error('Reading osu! failed:', error));
    },
    async close() {
      await Promise.allSettled([exports.close(), local.close(), helper.close()]);
    },
  };
}
