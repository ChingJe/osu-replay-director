// Electron main process: creates the window, serves `ord://` files, answers
// the renderer's IPC calls (handlers.ts) and sends it events. The services
// themselves (library, local installations, helper, pp, osu! API, ffmpeg,
// export queue) are built by the server's `createAppServices`; this file keeps
// what needs Electron. Exports render in a hidden window of their own (the
// render window, render-window.ts), made while the export queue has work.
// Started with `--export`, it runs the command line instead (cli.ts) and shows
// no window.
//
// Security model (see https://www.electronjs.org/docs/latest/tutorial/security):
// the page runs sandboxed with context isolation and no Node integration, may
// only load the app itself, and talks to this process exclusively through the
// validated `window.ord.invoke` channel, of which each window may call only its
// share (window-access.ts).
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
  screen,
  session,
  shell,
} from 'electron';
import type { IpcChannel, IpcEventName, IpcEvents, IpcResult } from '@ord/core';
import { createAppServices, isDataDirFixed, resolveCacheDir, resolveDataDir } from '@ord/server';
import type { AppServices, Encryption } from '@ord/server';
import type { IpcMainInvokeEvent } from 'electron';
import { APP_USER_MODEL_ID, windowKeyAction } from './app/app-menu.ts';
import { developmentOverrides, isPackagedBuild, resolveAppPaths } from './app/app-paths.ts';
import { devToolsEnabled, stopWarningScript } from './app/devtools.ts';
import { appPages, isAppUrl, isExternalLinkAllowed, parseDevServerUrl } from './app/app-url.ts';
import { CLI_EXIT_CODES, CLI_USAGE, applicationArguments, parseCliArgs } from './cli/cli.ts';
import { CliExport, interruptListener } from './cli/cli-export.ts';
import { isTestHooksBuild } from './app/build-flags.ts';
import { createAppLog, logPageCrashes, logUncaught } from './app/app-log.ts';
import { createDispatcher } from './ipc/dispatcher.ts';
import type { Dispatch } from './ipc/dispatcher.ts';
import { startupDispatch } from './ipc/startup-dispatch.ts';
import { createCloseGuard } from './windows/close-guard.ts';
import { beforeQuit, watchPage } from './windows/quit-flow.ts';
import { createHandlers } from './handlers/handlers.ts';
import { keychainEncryption } from './app/keychain.ts';
import { createEarlyProtocolHandler } from './app/early-protocol.ts';
import type { OrdRequestOptions } from './app/protocol.ts';
import { createStartupGate } from './app/startup-gate.ts';
import { updateFeedFor } from './app/update-feed.ts';
import { createRenderWindow, pageReplayJob } from './windows/render-window.ts';
import { RenderWindowKeeper } from './windows/render-window-keeper.ts';
import {
  DIALOG_FOLDERS_FILE,
  createDialogFolders,
  rememberingDialogs,
} from './files/dialog-folders.ts';
import { OUTPUT_FOLDERS_FILE, createOutputFolders } from './files/output-folders.ts';
import {
  BOOT_BACKGROUND_FILE,
  DEFAULT_BOOT_BACKGROUND,
  createBootBackground,
} from './files/boot-background.ts';
import type { BootBackground } from './files/boot-background.ts';
import { DROP_CHANNEL, EVENT_CHANNEL, FRAME_PORT_CHANNEL, INVOKE_CHANNEL } from './shared.ts';
import { acceptFramePorts } from './ipc/frame-channel.ts';
import {
  backgroundSwitches,
  backgroundWindowOptions,
  backgroundWindowsRequested,
  emulateFullScreen,
  showNow,
} from './windows/background-windows.ts';
import {
  channelAllowed,
  dropAllowed,
  isWorkerChannel,
  permissionAllowed,
  secureWebPreferences,
  senderWindow,
} from './windows/window-access.ts';

/** The folder of the bundled main script (`packages/desktop/dist` in the repository). */
const here = path.dirname(fileURLToPath(import.meta.url));
/** A packaged build; false when run from the repository, even by a renamed Electron. */
const packaged = isPackagedBuild(app.isPackaged, process.defaultApp);
const appPaths = resolveAppPaths({
  isPackaged: packaged,
  resourcesPath: process.resourcesPath,
  repoRoot: path.resolve(here, '..', '..', '..'),
});

/** Test runs on a desktop keep their windows from taking the focus (see background-windows.ts). */
const backgroundWindows = backgroundWindowsRequested(packaged, process.env);
const overrides = developmentOverrides(packaged);
const devServer = parseDevServerUrl(overrides.devServerUrl);
/** Whether the developer tools exist: in development, or with `--devtools`. */
const devTools = devToolsEnabled(process.argv, devServer);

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

// Lets tests keep Chromium's layout preset (caches, local storage) out of the user's folders.
if (overrides.userDataDir) app.setPath('userData', path.resolve(overrides.userDataDir));

// One instance per layout preset (the lock is tied to the userData folder): two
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
  if (backgroundWindows) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

// Recent Chromium versions no longer fall back to software WebGL by
// themselves when no usable GPU is found (virtual machines, WSL, test
// machines without a GPU), and the gameplay renderer needs WebGL 2. With this
// switch a hardware GPU is still used whenever one works; SwiftShader only
// stands in when none does. The page only ever loads the app's own content.
app.commandLine.appendSwitch('enable-unsafe-swiftshader');

// Automated runs (end-to-end tests, scripted checks) set ORD_MUTE_AUDIO=1: the audio still runs
// as usual (decoding, the audio clock, offline rendering), only nothing reaches the speakers.
// Chromium's fake audio output consumes the sound on a timer without opening the host's audio
// device, so such a run does not depend on that device: audio stacks differ between machines
// and can leave the audio clock stalled or slow, which would fail timing-dependent checks.
if (process.env.ORD_MUTE_AUDIO === '1') {
  app.commandLine.appendSwitch('mute-audio');
  app.commandLine.appendSwitch('disable-audio-output');
}

if (backgroundWindows) {
  const existing = app.commandLine.getSwitchValue('disable-features');
  for (const [name, value] of backgroundSwitches(existing))
    app.commandLine.appendSwitch(name, value);
}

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
/** The application's log (Electron's `logs` folder); what went wrong is written here. */
const appLog = createAppLog(app.getPath('logs'));
logUncaught(appLog);
logPageCrashes(appLog, app);
app.on('will-quit', () => appLog.flush());

let mainWindow: BrowserWindow | null = null;
let services: AppServices | null = null;
/**
 * The window is shown before the services are built, so what depends on them waits at these
 * gates: the page's IPC calls for the dispatcher, its `ord://` requests for the file server's
 * options. A wait that runs out answers with an error saying so (see startup-gate.ts).
 */
const SERVICES_TIMEOUT_MS = 60_000;
const dispatchGate = createStartupGate<Dispatch>('The application', SERVICES_TIMEOUT_MS);
const filesGate = createStartupGate<OrdRequestOptions>('The library', SERVICES_TIMEOUT_MS);
/** The background colour of the last run, for the window and the loading page (read before the window is made). */
let bootBackground: BootBackground | null = null;
/** The services being built, until they are; the window may be closed meanwhile (see `before-quit`). */
let starting: Promise<unknown> | null = null;
/**
 * End-to-end tests hold the services back (never in a packaged build) to look at the window
 * while they are not there yet; `ordTestReleaseServices()` lets them start.
 */
const holdServices = !packaged && process.env.ORD_TEST_HOLD_SERVICES === '1';
/** The command line's run, when started with `--export`. */
let cliExport: CliExport | null = null;
/** The render window while the export queue has work; null when tests stand in for it. */
let renderWindows: RenderWindowKeeper<BrowserWindow> | null = null;
/** The pages the windows load. */
const pages = appPages(devServer);

/** `<Videos>/osu-replay-director`; `ORD_VIDEO_DIR` names another folder (not in a packaged build). */
function defaultVideoFolder(): string {
  if (overrides.videoDir) return path.resolve(overrides.videoDir);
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
function systemKeychain(): Encryption {
  keychain ??= keychainEncryption(safeStorage, process.platform);
  return keychain;
}
const encryption: Encryption = {
  keychain: () => systemKeychain().keychain(),
  encrypt: (text) => systemKeychain().encrypt(text),
  decrypt: (data) => systemKeychain().decrypt(data),
};

/**
 * Sends an event to the main frame of the app's windows (the main window and the render
 * window), and only while they show the app's page.
 */
function sendEvent<E extends IpcEventName>(event: E, payload: IpcEvents[E]): void {
  if (cliExport) {
    if (event === 'export.changed') cliExport.changed(payload as IpcEvents['export.changed']);
    if (event === 'export.progress') {
      const { id, progress } = payload as IpcEvents['export.progress'];
      cliExport.progress(id, progress);
    }
  }
  if (event === 'export.changed') {
    renderWindows?.queueChanged(payload as IpcEvents['export.changed']);
  }
  for (const window of [mainWindow, renderWindows?.current ?? null]) {
    if (!window || window.isDestroyed()) continue;
    const frame = window.webContents.mainFrame;
    if (!isAppUrl(frame.url, devServer)) continue;
    try {
      frame.send(EVENT_CHANNEL, event, payload);
    } catch (error) {
      // The frame can go away between the check and the send (a reload, for example).
      console.warn(`Could not send ${event}:`, error);
    }
  }
}

/** How long the page has to write what it holds when the window is closed, ms. */
const CLOSE_TIMEOUT_MS = 8000;
/** How long the user has to decide when the page asks whether to quit with changes unsaved, ms. */
const CLOSE_ASKING_TIMEOUT_MS = 5 * 60 * 1000;

const closeGuard = createCloseGuard({
  timeoutMs: CLOSE_TIMEOUT_MS,
  askingTimeoutMs: CLOSE_ASKING_TIMEOUT_MS,
  ask() {
    const window = mainWindow;
    if (!window || window.isDestroyed()) return false;
    const frame = window.webContents.mainFrame;
    if (!isAppUrl(frame.url, devServer)) return false;
    try {
      frame.send(EVENT_CHANNEL, 'window.closeRequested', {});
      return true;
    } catch {
      return false;
    }
  },
});

const WINDOW_WIDTH = 1280;

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: 800,
    show: false,
    title: 'osu-replay-director',
    icon: appPaths.icon,
    backgroundColor: bootBackground?.current() ?? DEFAULT_BOOT_BACKGROUND,
    ...backgroundWindowOptions(
      backgroundWindows,
      screen.getAllDisplays().map((display) => display.bounds),
      WINDOW_WIDTH,
    ),
    webPreferences: secureWebPreferences(preload, { devTools }),
  });
  // Shown at once, with the loading page the page's HTML starts with (index.html).
  showNow(window, backgroundWindows);
  if (backgroundWindows) emulateFullScreen(window);

  // The page follows the window's full screen (the player's fullscreen button shows it, and its
  // Esc leaves it), whether F11 or the page itself changed it.
  window.on('enter-full-screen', () => sendEvent('window.fullScreenChanged', { on: true }));
  window.on('leave-full-screen', () => sendEvent('window.fullScreenChanged', { on: false }));

  // The keys the default menu gave (see app-menu.ts).
  window.webContents.on('before-input-event', (event, input) => {
    const action = windowKeyAction(input, devTools);
    if (!action) return;
    event.preventDefault();
    if (action === 'toggleFullScreen') window.setFullScreen(!window.isFullScreen());
    else window.webContents.toggleDevTools();
  });
  // Whoever opens the developer tools first reads why pasting there is dangerous.
  window.webContents.on('devtools-opened', () => {
    window.webContents.executeJavaScript(stopWarningScript()).catch(() => {});
  });
  // No menu bar either (Alt alone would show it): the app has its own controls. Nor does a pinch
  // gesture zoom the page.
  window.removeMenu();
  void window.webContents.setVisualZoomLevelLimits(1, 1);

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

  // Closing waits for the page to write what it still holds.
  window.on('close', (event) => closeGuard.onClose(event, () => window.close()));
  watchPage(window.webContents, closeGuard);
  void window.loadURL(pages.main);
  window.on('closed', () => {
    mainWindow = null;
    // The hidden render window must not keep the application running.
    if (!cliExport) app.quit();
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
let servicesClosed = false;
/** A quit is waiting for the services that are still being built. */
let quitWaiting = false;
app.on('before-quit', (event) => {
  if (!services) {
    // The window was closed while the services were still being built: they are ended first,
    // like any others, once they exist.
    if (starting !== null && !quitWaiting) {
      quitWaiting = true;
      void starting.then(
        () => app.quit(),
        () => {},
      );
    }
    if (starting !== null) event.preventDefault();
    return;
  }
  const started = services;
  // The window's `closed` and `window-all-closed` also ask to quit; while the services are still
  // closing, those requests must not let the process exit under them (an import's temporary file
  // would be left behind).
  if (shuttingDown && !servicesClosed) {
    event.preventDefault();
    return;
  }
  // The page writes what it holds first.
  beforeQuit(
    event,
    closeGuard,
    () => {
      // A second quit request during the close question must not close the services twice.
      if (shuttingDown) return;
      shuttingDown = true;
      void closeServices(started).finally(() => {
        servicesClosed = true;
        app.quit();
      });
    },
    () => shuttingDown,
  );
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

/** Whether the render window may take the next queued job: on the command line, only its own. */
function allowsNextJob(): boolean {
  return cliExport === null || cliExport.allowsNext();
}

/** The render window's keeper; there is always one on the command line. */
function renderer(): RenderWindowKeeper<BrowserWindow> {
  if (!renderWindows) throw new Error('No render window on this run.');
  return renderWindows;
}

/** Runs the command line's exports, then exits with their code. */
async function runCommandLine(
  started: AppServices,
  exportCommand: Extract<typeof command, { kind: 'export' }>,
): Promise<void> {
  const run = new CliExport(exportCommand, {
    library: started.library,
    exports: started.exports,
    layoutPresets: started.layoutPresets,
    readFile: (file) => readFile(file, 'utf8'),
    // The user's settings are the page's: the render window's page makes the job.
    replayJob: (replay, beatmap, layoutPreset, fps) =>
      pageReplayJob(renderer().ensure(), {
        replayId: replay.id,
        beatmap,
        ...(layoutPreset === undefined ? {} : { layoutPreset }),
        ...(fps === undefined ? {} : { fps }),
      }),
    startRenderer: async () => {
      renderer().ensure();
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

/**
 * What needs none of the services, set up before the window is made: the `ord://` files (the
 * page's own at once, the others as the services are ready), the permissions of the pages and
 * the IPC channels, whose calls wait for the dispatcher (see startup-dispatch.ts).
 */
function installEarlyHandlers(): void {
  protocol.handle(
    'ord',
    createEarlyProtocolHandler({
      webDist: devServer ? null : appPaths.webDist,
      background: () => bootBackground?.current() ?? DEFAULT_BOOT_BACKGROUND,
      services: filesGate,
    }),
  );
  const waitingDispatch = startupDispatch(dispatchGate);

  // Only the main window's own page may write text to the clipboard (its Copy buttons); every
  // other permission is refused (see `permissionAllowed`).
  const appUrl = (url: string): boolean => isAppUrl(url, devServer);
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) =>
    callback(
      permissionAllowed(
        { contents, permission, url: details.requestingUrl, isMainFrame: details.isMainFrame },
        mainWindow?.webContents,
        appUrl,
      ),
    ),
  );
  session.defaultSession.setPermissionCheckHandler(
    (contents, permission, requestingOrigin, details) =>
      permissionAllowed(
        {
          contents,
          permission,
          url: details.requestingUrl ?? requestingOrigin,
          isMainFrame: details.isMainFrame,
        },
        mainWindow?.webContents,
        appUrl,
      ),
  );

  const handleFrom =
    (allowed: typeof channelAllowed) =>
    (event: IpcMainInvokeEvent, channel: unknown, request: unknown) => {
      const from = senderWindow(
        event,
        { main: mainWindow, render: renderWindows?.current ?? null },
        (url) => isAppUrl(url, devServer),
      );
      if (!allowed(from, channel, request)) {
        return { ok: false, error: { code: 'BAD_REQUEST', message: 'Untrusted sender.' } };
      }
      return waitingDispatch(channel, request);
    };
  ipcMain.handle(INVOKE_CHANNEL, handleFrom(channelAllowed));
  // Only the preload calls this one, with the paths of dropped files it read itself.
  ipcMain.handle(DROP_CHANNEL, handleFrom(dropAllowed));
}

/**
 * Builds the services and everything that stands on them (the dispatcher, the render window, the
 * file server's options), then lets the waiting calls of the page through. Runs beside the main
 * window's start, not before it.
 */
async function buildServices(): Promise<AppServices> {
  if (holdServices) {
    await new Promise<void>((release) => {
      (globalThis as { ordTestReleaseServices?: () => void }).ordTestReleaseServices = release;
    });
  }
  const started = await createAppServices({
    dataDir,
    dataDirFixed: isDataDirFixed(),
    cacheDir,
    settingsDir: app.getPath('userData'),
    shellSettingsFiles: [DIALOG_FOLDERS_FILE, OUTPUT_FOLDERS_FILE, BOOT_BACKGROUND_FILE],
    helperExecutable: appPaths.helper,
    builtinSkins: appPaths.builtinSkins,
    webDist: devServer ? null : appPaths.webDist,
    // The test overrides of the osu! folders are for development builds only.
    pathOverrides: !packaged,
    appVersion: app.getVersion(),
    encryption,
    defaultVideoFolder: defaultVideoFolder(),
    // Bundled beside this script (build.mjs).
    mediaWorker: path.join(here, 'media-inspect-worker.mjs'),
    indexWorker: path.join(here, 'media-index-worker.mjs'),
    // The measuring mode of exports: each export's timings go to the application's log folder.
    ...(process.env.ORD_EXPORT_PROFILE === '1' ? { exportProfileFolder: app.getPath('logs') } : {}),
    // Chromium's network stack, so that the system's proxy settings apply.
    fetch: (url, init) => net.fetch(url, init),
    // Only a packaged build looks for a newer version (see update-feed.ts).
    updateFetch: updateFeedFor(packaged, process.env),
    emit: sendEvent,
    log: appLog,
  });
  services = started;
  // A command line export computes the pp of its own play only (when its video shows them),
  // not of the whole library.
  started.start({ libraryPerformance: command.kind !== 'export' });

  // The tests count the bytes read through `ord://` (never in a packaged build).
  const counted: Record<string, number> = {};
  const counting = !packaged && process.env.ORD_TEST_COUNT_SERVED === '1';
  if (counting) (globalThis as { __ordServed?: Record<string, number> }).__ordServed = counted;
  filesGate.open({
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
  });

  // Each kind of file dialog opens in the folder it was last used in.
  const fileDialogs = rememberingDialogs(
    createDialogFolders(path.join(app.getPath('userData'), DIALOG_FOLDERS_FILE), {
      // Exported videos and thumbnails go to the same folder until the user picks another.
      'export-thumbnail': defaultVideoFolder(),
    }),
    {
      open: async (options) => {
        const result = mainWindow
          ? await dialog.showOpenDialog(mainWindow, options)
          : await dialog.showOpenDialog(options);
        return result.canceled ? [] : result.filePaths;
      },
      save: async (options) => {
        const result = mainWindow
          ? await dialog.showSaveDialog(mainWindow, options)
          : await dialog.showSaveDialog(options);
        return result.canceled || result.filePath === '' ? null : result.filePath;
      },
    },
  );
  const handlers = createHandlers({
    warn: (message, error) => appLog.warn(message, error),
    log: appLog,
    library: started.library,
    libraryLocation: started.libraryLocation,
    trashItem,
    openFolder,
    cacheDir,
    performance: started.performance,
    ffmpeg: started.ffmpeg,
    osuApi: started.osuApi,
    pictures: started.pictures,
    exports: started.exports,
    storage: started.storage,
    layoutPresets: started.layoutPresets,
    stylePacks: started.stylePacks,
    projects: started.projects,
    assets: started.assets,
    peaks: started.peaks,
    imports: started.imports,
    mediaFiles: started.mediaFiles,
    assetUsage: (sha256, places) => started.assetUsage(sha256, places),
    settings: started.settings,
    updates: started.updates,
    captureEnabled: isTestHooksBuild(),
    appInfo: { version: app.getVersion(), platform: process.platform, dataDir, cacheDir },
    showOpenDialog: fileDialogs.open,
    showSaveDialog: fileDialogs.save,
    pickFolder: async (title) => {
      const options = { title, properties: ['openDirectory' as const] };
      const result = mainWindow
        ? await dialog.showOpenDialog(mainWindow, options)
        : await dialog.showOpenDialog(options);
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
    showInFolder: (file) => shell.showItemInFolder(file),
    outputFolders: createOutputFolders(path.join(app.getPath('userData'), OUTPUT_FOLDERS_FILE)),
    isFullScreen: () => mainWindow?.isFullScreen() ?? false,
    setFullScreen: (on) => mainWindow?.setFullScreen(on),
    answerClose: (answer) => closeGuard.answer(answer),
    setBackground: async (color) => {
      mainWindow?.setBackgroundColor(color);
      await bootBackground?.remember(color).catch((error: unknown) => {
        // Only the next start's first colour is lost: the page works as it is.
        appLog.warn('The window background colour could not be kept.', error);
      });
    },
    // A changed library also starts computing the new items' pp.
    emit: started.emit,
    allowsNextJob,
  });
  const dispatch = createDispatcher(
    handlers,
    (error) => appLog.error('IPC handler failed:', error),
    (channel, error) => {
      // A cancelled job is the user's own doing.
      if (error.code !== 'CANCELLED') {
        appLog.write('warn', `Request ${channel} failed (${error.code}): ${error.message}`);
      }
    },
  );

  // End-to-end tests stand in for the render window from this process (see e2e/export.e2e.ts);
  // never in a packaged build, whatever its environment.
  const testWorker = !packaged && process.env.ORD_TEST_EXPORT_WORKER === '1';
  if (!testWorker) {
    renderWindows = new RenderWindowKeeper({
      create: () =>
        createRenderWindow({
          preload,
          pageUrl: pages.render,
          background: backgroundWindows,
          log: {
            note: (message) => appLog.note(message),
            warn: (message) => appLog.warn(message),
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
        if (!allowsNextJob()) return;
        void started.exports
          .failNextQueued('The renderer could not start: it stopped several times in a row.')
          .catch((error: unknown) => console.error('Could not fail the export:', error));
      },
    });
    renderWindows.queueChanged(started.exports.state());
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

  // Only the render window's page may open a channel for its frames; any other sender's ports
  // are closed unread.
  ipcMain.on(FRAME_PORT_CHANNEL, (event) => {
    const from = senderWindow(
      event,
      { main: mainWindow, render: renderWindows?.current ?? null },
      (url) => isAppUrl(url, devServer),
    );
    acceptFramePorts(from, event.ports, dispatch);
  });
  dispatchGate.open(dispatch);
  return started;
}

app
  .whenReady()
  .then(async () => {
    if (!isPrimaryInstance || command.kind === 'help' || command.kind === 'error') return;
    // Before any window: no application menu at all.
    Menu.setApplicationMenu(null);
    bootBackground = await createBootBackground(
      path.join(app.getPath('userData'), BOOT_BACKGROUND_FILE),
    );
    installEarlyHandlers();
    if (command.kind === 'export') {
      const started = await buildServices();
      await runCommandLine(started, command);
      return;
    }
    // The window is shown while the services are built, with the loading page.
    const building = buildServices();
    starting = building;
    mainWindow = createWindow();
    await building;
  })
  .catch(async (error: unknown) => {
    console.error('Failed to start:', error);
    // The command line may have failed with a job running: cancel it and save the queue.
    if (services) await closeServices(services);
    app.exit(1);
  });
