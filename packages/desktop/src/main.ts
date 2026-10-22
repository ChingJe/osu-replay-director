// Electron main process: creates the window, serves `ord://` files, answers
// the renderer's IPC calls (handlers.ts) and sends it events.
//
// Security model (see https://www.electronjs.org/docs/latest/tutorial/security):
// the page runs sandboxed with context isolation and no Node integration, may
// only load the app itself, and talks to this process exclusively through the
// validated `window.ord.invoke` channel.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BrowserWindow,
  app,
  dialog,
  ipcMain,
  net,
  protocol,
  safeStorage,
  session,
  shell,
} from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { OSU_API_REQUESTS_PER_MINUTE } from '@ord/core';
import type { IpcEventName, IpcEvents, LibraryKind } from '@ord/core';
import {
  ApiCache,
  DirectoryListings,
  EncryptedFileCredentialStore,
  HelperClient,
  LocalSources,
  PerformanceService,
  createFfmpegService,
  dataPaths,
  lazerCacheDir,
  nodeDetectHost,
  OsuApiClient,
  RateLimiter,
  openLibrary,
  performanceCacheFile,
  resolveCacheDir,
  resolveDataDir,
  resolveOrdUrl,
} from '@ord/server';
import type { OrdRoots } from '@ord/server';
import { resolveAppPaths } from './app-paths.ts';
import {
  PRODUCTION_APP_URL,
  isAppUrl,
  isExternalLinkAllowed,
  parseDevServerUrl,
} from './app-url.ts';
import { createDispatcher } from './dispatcher.ts';
import { createHandlers } from './handlers.ts';
import type { EmitEvent } from './handlers.ts';
import { keychainEncryption } from './keychain.ts';
import { handleOrdRequest } from './protocol.ts';
import { EVENT_CHANNEL, INVOKE_CHANNEL } from './shared.ts';

/** The folder of the bundled main script (`packages/desktop/dist` in the repository). */
const here = path.dirname(fileURLToPath(import.meta.url));
const appPaths = resolveAppPaths({
  isPackaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
  repoRoot: path.resolve(here, '..', '..', '..'),
});

const devServer = parseDevServerUrl(process.env.ORD_DEV_SERVER_URL);

// Lets tests keep Chromium's profile (caches, local storage) out of the user's folders.
if (process.env.ORD_USER_DATA_DIR)
  app.setPath('userData', path.resolve(process.env.ORD_USER_DATA_DIR));

// One instance per profile (the lock is tied to the userData folder): two
// instances would share and overwrite each other's library state. A second
// launch hands over to the running instance, which brings its window forward.
const isPrimaryInstance = app.requestSingleInstanceLock();
if (!isPrimaryInstance) app.quit();
app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

// Recent Chromium versions no longer fall back to software WebGL by
// themselves when no usable GPU is found (virtual machines, WSL, test
// machines without a GPU), and the gameplay renderer needs WebGL 2. With this
// switch a hardware GPU is still used whenever one works; SwiftShader only
// stands in when none does. The page only ever loads the app's own content.
app.commandLine.appendSwitch('enable-unsafe-swiftshader');

// Automated runs (end-to-end tests, scripted checks) set ORD_MUTE_AUDIO=1:
// the audio still runs as usual, only nothing reaches the speakers.
if (process.env.ORD_MUTE_AUDIO === '1') app.commandLine.appendSwitch('mute-audio');

// Must run before the app is ready. `standard` and `secure` give ord:// URLs
// normal origins and a secure context; `supportFetchAPI` allows fetch();
// `stream` lets media elements play responses progressively; `corsEnabled`
// allows the cross-origin fetch() from the app's page (a different origin).
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'ord',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

const dataDir = resolveDataDir();
const paths = dataPaths(dataDir);
/** Directory listings cached for ord:// lookups; dropped whenever an import changes the library. */
const listings = new DirectoryListings();

let mainWindow: BrowserWindow | null = null;

// The local osu! installations, read (never written) in the background. The
// helper reads osu!lazer's database; it starts at its first use.
const cacheDir = resolveCacheDir();
const helper = new HelperClient({
  executable: appPaths.helper,
  cacheDir: lazerCacheDir(cacheDir),
  log: (message) => console.log(`[helper] ${message}`),
});
const local = new LocalSources({
  settingsFile: path.join(app.getPath('userData'), 'local-sources.json'),
  cacheDir,
  helper,
  // The test overrides of the osu! folders are for development builds only.
  host: nodeDetectHost({ pathOverrides: !app.isPackaged }),
  warn: (message, error) => console.warn(message, ...(error === undefined ? [] : [error])),
  onStatus: (statuses) => sendEvent('sources.changed', { statuses }),
  onProgress: (source, progress) => sendEvent('library.scanProgress', { source, ...progress }),
  onChange: (kinds) => libraryChanged(kinds),
});

// The user's own ffmpeg (never shipped with the app), for exports with hardware encoders.
const ffmpeg = createFfmpegService({
  settingsFile: path.join(app.getPath('userData'), 'ffmpeg.json'),
});

const roots: OrdRoots = {
  songs: paths.songs,
  skins: paths.skins,
  replays: paths.replays,
  builtinSkins: appPaths.builtinSkins,
  app: devServer ? null : appPaths.webDist,
  local,
};

// Star ratings and pp, computed by the helper in the background and kept in the cache folder.
const performance = new PerformanceService({
  helper,
  cacheFile: performanceCacheFile(cacheDir),
  resolveFile: async (url) => {
    const resolution = await resolveOrdUrl(url, roots, listings);
    return resolution.ok ? resolution.filePath : null;
  },
  onProgress: (progress) => sendEvent('library.ppProgress', progress),
  onChange: (kinds) => sendEvent('library.changed', { kinds }),
  log: (message, error) => console.warn(message, ...(error === undefined ? [] : [error])),
});

/** Tells the page that lists changed, and computes what the new items need. */
function libraryChanged(kinds: LibraryKind[]): void {
  sendEvent('library.changed', { kinds });
  if (kinds.includes('songs') || kinds.includes('replays')) performance.update();
}

/** The handlers' events; a changed library also goes through {@link libraryChanged}. */
const emitEvent: EmitEvent = (event, payload) => {
  if (event === 'library.changed') libraryChanged((payload as IpcEvents['library.changed']).kinds);
  else sendEvent(event, payload);
};

/** Only the app's own top-level page may call IPC; never subframes or other pages. */
function isTrustedSender(event: IpcMainInvokeEvent): boolean {
  const frame = event.senderFrame;
  return (
    frame !== null &&
    frame === event.sender.mainFrame &&
    mainWindow !== null &&
    event.sender === mainWindow.webContents &&
    isAppUrl(frame.url, devServer)
  );
}

/** Sends an event to the main frame of the app's window, and only while it shows the app's page. */
function sendEvent<E extends IpcEventName>(event: E, payload: IpcEvents[E]): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const frame = mainWindow.webContents.mainFrame;
  if (!isAppUrl(frame.url, devServer)) return;
  try {
    frame.send(EVENT_CHANNEL, event, payload);
  } catch (error) {
    // The frame can go away between the check and the send (a reload, for example).
    console.warn(`Could not send ${event}:`, error);
  }
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    title: 'osu-replay-director',
    backgroundColor: '#15151c',
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
    },
  });
  window.once('ready-to-show', () => window.show());

  // Navigation away from the app is never allowed; https links open in the browser.
  window.webContents.on('will-navigate', (event, url) => {
    if (isAppUrl(url, devServer)) return;
    event.preventDefault();
    if (isExternalLinkAllowed(url)) void shell.openExternal(url);
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalLinkAllowed(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  void window.loadURL(devServer ? devServer.href : PRODUCTION_APP_URL);
  window.on('closed', () => {
    mainWindow = null;
  });
  return window;
}

app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault());
});

app.on('window-all-closed', () => {
  app.quit();
});

/** How long quitting waits for the scans and the helper to end. */
const SHUTDOWN_TIMEOUT_MS = 3000;

// Scans are cancelled and the helper is asked to exit before the app does,
// but a scan stuck on a slow disk must not keep the app from quitting.
let shuttingDown = false;
app.on('before-quit', (event) => {
  if (shuttingDown) return;
  shuttingDown = true;
  event.preventDefault();
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, SHUTDOWN_TIMEOUT_MS);
  });
  // The background computation stops (and saves what it computed) before the helper ends.
  const helperDone = performance.close().then(
    () => helper.close(),
    () => helper.close(),
  );
  void Promise.race([Promise.allSettled([local.close(), helperDone]), timeout]).finally(() => {
    clearTimeout(timer);
    app.quit();
  });
});

app
  .whenReady()
  .then(async () => {
    if (!isPrimaryInstance) return;
    const library = await openLibrary({
      paths,
      builtinSkins: roots.builtinSkins,
      onChange: () => listings.clear(),
      local,
      performance,
    });
    // Computes what the cache lacks; scans and imports start it again (libraryChanged).
    performance.update();
    // Lists the cached indexes at once; the scans that update them go on in the background.
    void local.start().catch((error: unknown) => console.error('Reading osu! failed:', error));
    // The osu! API, when the user has set it up. The keychain is ready only now.
    const osuApi = new OsuApiClient({
      credentials: new EncryptedFileCredentialStore({
        file: path.join(app.getPath('userData'), 'osu-api-credentials.json'),
        encryption: keychainEncryption(safeStorage, process.platform),
      }),
      cache: new ApiCache({ folder: path.join(cacheDir, 'osu-api') }),
      limiter: new RateLimiter({ perMinute: OSU_API_REQUESTS_PER_MINUTE, maxWaitMs: 60_000 }),
      // Chromium's network stack, so that the system's proxy settings apply.
      fetch: (url, init) => net.fetch(url, init),
      log: (message) => console.warn(message),
    });
    osuApi.onStatus((status) => sendEvent('osuApi.changed', status));
    const dispatch = createDispatcher(
      createHandlers({
        library,
        appInfo: { version: app.getVersion(), platform: process.platform, dataDir },
        showOpenDialog: async (options) => {
          const result = mainWindow
            ? await dialog.showOpenDialog(mainWindow, options)
            : await dialog.showOpenDialog(options);
          return result.canceled ? [] : result.filePaths;
        },
        pickFolder: async (title) => {
          const options = { title, properties: ['openDirectory' as const] };
          const result = mainWindow
            ? await dialog.showOpenDialog(mainWindow, options)
            : await dialog.showOpenDialog(options);
          return result.canceled ? null : (result.filePaths[0] ?? null);
        },
        performance,
        ffmpeg,
        emit: emitEvent,
        osuApi,
      }),
      (error) => console.error('IPC handler failed:', error),
    );

    // The app needs no browser permissions (camera, notifications, ...) but fullscreen, which
    // the player asks for (its F key and button).
    session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) =>
      callback(permission === 'fullscreen'),
    );
    session.defaultSession.setPermissionCheckHandler(
      (_contents, permission) => permission === 'fullscreen',
    );

    protocol.handle('ord', (request) =>
      handleOrdRequest(request, {
        roots,
        listings,
        onRejected: (url, reason) => console.warn(`Rejected ${url}: ${reason}`),
      }),
    );

    ipcMain.handle(INVOKE_CHANNEL, (event, channel: unknown, request: unknown) => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'BAD_REQUEST', message: 'Untrusted sender.' } };
      }
      return dispatch(channel, request);
    });

    mainWindow = createWindow();
  })
  .catch((error: unknown) => {
    console.error('Failed to start:', error);
    app.exit(1);
  });
