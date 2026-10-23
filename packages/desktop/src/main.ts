// Electron main process: creates the window, serves `ord://` files, answers
// the renderer's IPC calls (handlers.ts) and sends it events. The services
// themselves (library, local installations, helper, pp, osu! API, ffmpeg,
// export queue) are built by the server's `createAppServices`; this file keeps
// what needs Electron. Started with `--export`, it runs the command line
// instead (cli.ts) and shows no window.
//
// Security model (see https://www.electronjs.org/docs/latest/tutorial/security):
// the page runs sandboxed with context isolation and no Node integration, may
// only load the app itself, and talks to this process exclusively through the
// validated `window.ord.invoke` channel.
import { mkdir, readFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BrowserWindow,
  Menu,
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
import type { IpcChannel, IpcEventName, IpcEvents, IpcResult } from '@ord/core';
import { createAppServices, isDataDirFixed, resolveCacheDir, resolveDataDir } from '@ord/server';
import type { AppServices, Encryption } from '@ord/server';
import { APP_USER_MODEL_ID, applicationMenuTemplate, windowKeyAction } from './app-menu.ts';
import { isPackagedBuild, resolveAppPaths } from './app-paths.ts';
import {
  PRODUCTION_APP_URL,
  isAppUrl,
  isExternalLinkAllowed,
  parseDevServerUrl,
} from './app-url.ts';
import { CLI_EXIT_CODES, CLI_USAGE, applicationArguments, parseCliArgs } from './cli.ts';
import { CliExport, defaultReplayJob, interruptListener } from './cli-export.ts';
import { createDispatcher } from './dispatcher.ts';
import { createHandlers } from './handlers.ts';
import { keychainEncryption } from './keychain.ts';
import { handleOrdRequest } from './protocol.ts';
import { createRenderWindow } from './render-window.ts';
import { EVENT_CHANNEL, INVOKE_CHANNEL } from './shared.ts';

/** The folder of the bundled main script (`packages/desktop/dist` in the repository). */
const here = path.dirname(fileURLToPath(import.meta.url));
/** A packaged build; false when run from the repository, even by a renamed Electron. */
const packaged = isPackagedBuild(app.isPackaged, process.defaultApp);
const appPaths = resolveAppPaths({
  isPackaged: packaged,
  resourcesPath: process.resourcesPath,
  repoRoot: path.resolve(here, '..', '..', '..'),
});

const devServer = parseDevServerUrl(process.env.ORD_DEV_SERVER_URL);

// Windows groups the taskbar button and names notifications by this id.
if (process.platform === 'win32') app.setAppUserModelId(APP_USER_MODEL_ID);
const preload = path.join(here, 'preload.cjs');

const command = parseCliArgs(
  applicationArguments(process.argv, process.defaultApp === true),
  process.cwd(),
);
if (command.kind === 'help') {
  process.stdout.write(CLI_USAGE);
  app.exit(CLI_EXIT_CODES.ok);
} else if (command.kind === 'error') {
  process.stderr.write(`${command.message}\nSee --help.\n`);
  app.exit(CLI_EXIT_CODES.usage);
}

// Lets tests keep Chromium's profile (caches, local storage) out of the user's folders.
if (process.env.ORD_USER_DATA_DIR)
  app.setPath('userData', path.resolve(process.env.ORD_USER_DATA_DIR));

// One instance per profile (the lock is tied to the userData folder): two
// instances would share and overwrite each other's library state. A second
// launch hands over to the running instance, which brings its window forward.
// The command line needs the library to itself as well.
const isPrimaryInstance = app.requestSingleInstanceLock();
if (!isPrimaryInstance) {
  if (command.kind === 'export') {
    process.stderr.write('osu-replay-director is running; close it to export from here.\n');
    app.exit(CLI_EXIT_CODES.failed);
  } else {
    app.quit();
  }
}
app.on('second-instance', (_event, argv) => {
  if (!mainWindow || argv.includes('--export')) return;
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
const cacheDir = resolveCacheDir();

let mainWindow: BrowserWindow | null = null;
let services: AppServices | null = null;
/** The command line's run, when started with `--export`. */
let cliExport: CliExport | null = null;

/** `<Videos>/osu-replay-director`; `ORD_VIDEO_DIR` names another folder (for tests). */
function defaultVideoFolder(): string {
  if (process.env.ORD_VIDEO_DIR) return path.resolve(process.env.ORD_VIDEO_DIR);
  let videos: string;
  try {
    videos = app.getPath('videos');
  } catch {
    // Linux without a known Videos folder.
    videos = path.join(app.getPath('home'), 'Videos');
  }
  return path.join(videos, 'osu-replay-director');
}

/**
 * Moves a deleted item to the system's trash. End-to-end tests name a folder to move it to
 * instead (`ORD_TEST_TRASH_DIR`, never in a packaged build), so that they leave nothing in the
 * trash of the machine they run on.
 */
async function trashItem(item: string): Promise<void> {
  const testTrash = packaged ? undefined : process.env.ORD_TEST_TRASH_DIR;
  if (!testTrash) return shell.trashItem(item);
  await mkdir(testTrash, { recursive: true });
  await rename(item, path.join(testTrash, `${Date.now()}-${path.basename(item)}`));
}

/** Opens a folder in the file manager; rejects with what went wrong (`shell.openPath` resolves to it). */
async function openFolder(folder: string): Promise<void> {
  const problem = await shell.openPath(folder);
  if (problem !== '') throw new Error(`The folder could not be opened: ${problem}`);
}

let keychain: Encryption | null = null;
/** The system's keychain, asked for only when the osu! API first needs it. */
const encryption: Encryption = {
  get available() {
    keychain ??= keychainEncryption(safeStorage, process.platform);
    return keychain.available;
  },
  get keychainName() {
    keychain ??= keychainEncryption(safeStorage, process.platform);
    return keychain.keychainName;
  },
  encrypt(text) {
    keychain ??= keychainEncryption(safeStorage, process.platform);
    return keychain.encrypt(text);
  },
  decrypt(data) {
    keychain ??= keychainEncryption(safeStorage, process.platform);
    return keychain.decrypt(data);
  },
};

/** The channels only the render window may call. */
function isWorkerChannel(channel: unknown): boolean {
  return typeof channel === 'string' && channel.startsWith('exportWorker.');
}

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
  if (cliExport) {
    if (event === 'export.changed') cliExport.changed(payload as IpcEvents['export.changed']);
    if (event === 'export.progress') {
      const { id, progress } = payload as IpcEvents['export.progress'];
      cliExport.progress(id, progress);
    }
  }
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
    icon: appPaths.icon,
    backgroundColor: '#15151c',
    webPreferences: {
      preload,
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

  // The page's own fullscreen (the player's F key and button) also makes the window full
  // screen. F11 then leaves both: leaving only the window's would leave the page believing it
  // is still full screen.
  let pageFullScreen = false;
  window.on('enter-html-full-screen', () => {
    pageFullScreen = true;
  });
  window.on('leave-html-full-screen', () => {
    pageFullScreen = false;
  });
  const toggleFullScreen = (): void => {
    if (!pageFullScreen) {
      window.setFullScreen(!window.isFullScreen());
      return;
    }
    window.once('leave-html-full-screen', () => {
      if (!window.isDestroyed()) window.setFullScreen(false);
    });
    void window.webContents
      .executeJavaScript('document.fullscreenElement && document.exitFullscreen()', true)
      .catch((error: unknown) => console.warn('Could not leave fullscreen:', error));
  };

  // The keys the default menu gave (see app-menu.ts).
  window.webContents.on('before-input-event', (event, input) => {
    const action = windowKeyAction(input, process.platform, !packaged);
    if (!action) return;
    event.preventDefault();
    if (action === 'toggleFullScreen') toggleFullScreen();
    else if (action === 'toggleDevTools') window.webContents.toggleDevTools();
    else window.webContents.reload();
  });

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
  // The command line ends by itself once its exports are done.
  if (!cliExport) app.quit();
});

/** How long quitting waits for the export queue, the scans and the helper to end. */
const SHUTDOWN_TIMEOUT_MS = 3000;

// The running export is cancelled, scans are cancelled and the helper is asked
// to exit before the app does, but a scan stuck on a slow disk must not keep
// the app from quitting.
let shuttingDown = false;
app.on('before-quit', (event) => {
  if (shuttingDown || !services) return;
  shuttingDown = true;
  event.preventDefault();
  void closeServices(services).finally(() => app.quit());
});

/** Ends the services, waiting at most {@link SHUTDOWN_TIMEOUT_MS}; never rejects. */
async function closeServices(started: AppServices): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, SHUTDOWN_TIMEOUT_MS);
  });
  await Promise.race([started.close().catch(() => {}), timeout]);
  clearTimeout(timer);
}

/** Runs the command line's exports, then exits with their code. */
async function runCommandLine(
  started: AppServices,
  exportCommand: Extract<typeof command, { kind: 'export' }>,
): Promise<void> {
  const run = new CliExport(exportCommand, {
    library: started.library,
    exports: started.exports,
    readFile: (file) => readFile(file, 'utf8'),
    replayJob: async (replay, beatmap) => defaultReplayJob(replay, beatmap),
    startRenderer: async () => {
      createRenderWindow({
        preload,
        pageUrl: devServer ? devServer.href : PRODUCTION_APP_URL,
      });
    },
    stdout: (line) => process.stdout.write(`${line}\n`),
    stderr: (line) => process.stderr.write(`${line}\n`),
  });
  cliExport = run;
  process.on(
    'SIGINT',
    interruptListener(run, () => {
      void closeServices(started).finally(() => app.exit(CLI_EXIT_CODES.cancelled));
    }),
  );
  const code = await run.run();
  await closeServices(started);
  app.exit(code);
}

app
  .whenReady()
  .then(async () => {
    if (!isPrimaryInstance || command.kind === 'help' || command.kind === 'error') return;
    // Before any window: no menu bar on Windows and Linux, a minimal menu on macOS.
    const menu = applicationMenuTemplate(process.platform);
    Menu.setApplicationMenu(menu ? Menu.buildFromTemplate(menu) : null);
    const started = await createAppServices({
      dataDir,
      dataDirFixed: isDataDirFixed(),
      cacheDir,
      settingsDir: app.getPath('userData'),
      helperExecutable: appPaths.helper,
      builtinSkins: appPaths.builtinSkins,
      webDist: devServer ? null : appPaths.webDist,
      // The test overrides of the osu! folders are for development builds only.
      pathOverrides: !packaged,
      encryption,
      defaultVideoFolder: defaultVideoFolder(),
      // Chromium's network stack, so that the system's proxy settings apply.
      fetch: (url, init) => net.fetch(url, init),
      emit: sendEvent,
      log: {
        info: (message) => console.log(message),
        warn: (message, error) => console.warn(message, ...(error === undefined ? [] : [error])),
        error: (message, error) => console.error(message, ...(error === undefined ? [] : [error])),
      },
    });
    services = started;
    started.start();

    protocol.handle('ord', (request) =>
      handleOrdRequest(request, {
        roots: started.roots,
        listings: started.listings,
        onRejected: (url, reason) => console.warn(`Rejected ${url}: ${reason}`),
      }),
    );

    const handlers = createHandlers({
      warn: (message, error) => console.warn(message, error),
      library: started.library,
      libraryLocation: started.libraryLocation,
      trashItem,
      openFolder,
      cacheDir,
      performance: started.performance,
      ffmpeg: started.ffmpeg,
      osuApi: started.osuApi,
      exports: started.exports,
      storage: started.storage,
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
      showInFolder: (file) => shell.showItemInFolder(file),
      // A changed library also starts computing the new items' pp.
      emit: started.emit,
    });
    // The command line's render window gets only the command line's jobs.
    const next = handlers['exportWorker.next'];
    handlers['exportWorker.next'] = async (request) =>
      cliExport && !cliExport.allowsNext() ? null : next(request);
    const dispatch = createDispatcher(handlers, (error) =>
      console.error('IPC handler failed:', error),
    );

    // End-to-end tests stand in for the render window from this process (see e2e/export.e2e.ts);
    // never in a packaged build, whatever its environment.
    if (!packaged && process.env.ORD_TEST_EXPORT_WORKER === '1') {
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

    // The app needs no browser permissions (camera, notifications, ...) but fullscreen, which
    // the player asks for (its F key and button).
    session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) =>
      callback(permission === 'fullscreen'),
    );
    session.defaultSession.setPermissionCheckHandler(
      (_contents, permission) => permission === 'fullscreen',
    );

    ipcMain.handle(INVOKE_CHANNEL, (event, channel: unknown, request: unknown) => {
      // The render window's channels are not the main window's to call.
      if (!isTrustedSender(event) || isWorkerChannel(channel)) {
        return { ok: false, error: { code: 'BAD_REQUEST', message: 'Untrusted sender.' } };
      }
      return dispatch(channel, request);
    });

    if (command.kind === 'export') {
      await runCommandLine(started, command);
      return;
    }
    mainWindow = createWindow();
  })
  .catch(async (error: unknown) => {
    console.error('Failed to start:', error);
    // The command line may have failed with a job running: cancel it and save the queue.
    if (services) await closeServices(services);
    app.exit(1);
  });
