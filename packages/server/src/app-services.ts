/**
 * Everything the main process runs, built in one place (the desktop shell and the command line
 * use the same): the library and the local osu! installations, the .NET helper, the osu! API,
 * ffmpeg and the export queue, wired to each other and to the events the shell sends. The shell
 * keeps only what needs Electron (windows, dialogs, the keychain, the `ord://` protocol).
 */

import type { IpcEventName, IpcEvents } from '@ord/core';
import type { DirectoryListings } from './directory-listings.ts';
import type { ExportQueue } from './export/queue.ts';
import type { FfmpegService } from './ffmpeg/detect.ts';
import type { HelperClient } from './helper/client.ts';
import type { LocalSources } from './installs/sources.ts';
import type { LibraryService } from './library.ts';
import type { FetchLike, OsuApiService } from './osu-api/client.ts';
import type { Encryption } from './osu-api/credentials.ts';

export interface AppServicesOptions {
  /** The library folder (`resolveDataDir`). */
  dataDir: string;
  /** The cache folder (`resolveCacheDir`): local installations' indexes, the API cache, export temp files. */
  cacheDir: string;
  /** The application's settings folder (Electron's `userData`): local sources, ffmpeg, credentials, the queue. */
  settingsDir: string;
  /** The .NET helper's executable. */
  helperExecutable: string;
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

/** Builds and wires the services; nothing starts until `start`. */
export function createAppServices(options: AppServicesOptions): Promise<AppServices> {
  void options;
  return Promise.reject(new Error('not implemented'));
}
