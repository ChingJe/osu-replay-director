// The page runs sandboxed with context isolation and no Node integration, may only load the app
// itself, and calls only its window's share of the validated `window.ord.invoke` channel.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  BrowserWindow,
  Menu,
  app,
  dialog,
  ipcMain,
  nativeTheme,
  net,
  powerSaveBlocker,
  protocol,
  safeStorage,
  screen,
  shell,
} from 'electron';
import type { IpcEventName, IpcEvents } from '@ord/core';
import { resolveCacheDir, resolveDataDir } from '@ord/server';
import type { AppServices } from '@ord/server';
import { APP_USER_MODEL_ID, windowKeyAction } from './app/app-menu.ts';
import { developmentOverrides, isPackagedBuild, resolveAppPaths } from './app/app-paths.ts';
import { devToolsEnabled, stopWarningScript } from './app/devtools.ts';
import { appPages, isAppUrl, isExternalLinkAllowed, parseDevServerUrl } from './app/app-url.ts';
import {
  CLI_EXIT_CODES,
  CLI_USAGE,
  applicationArguments,
  parseCliArgs,
  relaunchArguments,
} from './cli/cli.ts';
import type * as StyleCommands from './cli/style-commands.ts';
import type { StyleCommand } from './cli/cli.ts';
import { styleCommandOf } from './cli/style-run.ts';
import { scratchPath, sweepStaleScratch } from './cli/style-scratch.ts';
import { CliExport, interruptListener } from './cli/cli-export.ts';
import { createAppLog, logPageCrashes, logUncaught } from './app/app-log.ts';
import {
  createStartupTimeline,
  loadMainPage,
  watchChildProcesses,
} from './app/startup-timeline.ts';
import type { Dispatch } from './ipc/dispatcher.ts';
import { installEarlyHandlers } from './ipc/early-handlers.ts';
import { startupDispatch } from './ipc/startup-dispatch.ts';
import { createCloseGuard } from './windows/close-guard.ts';
import { beforeQuit, quitWhenStarted, watchPage } from './windows/quit-flow.ts';
import { buildServices } from './handlers/build-services.ts';
import type { ServicesEnvironment } from './handlers/build-services.ts';
import { Practice, practiceEnvironment } from './handlers/practice.ts';
import { keychainEncryption, lazyEncryption } from './app/keychain.ts';
import type { OrdRequestOptions } from './app/protocol.ts';
import { StartupClock, createStartupGate, withinLimit } from './app/startup-gate.ts';
import { failStart } from './app/start-failure.ts';
import { updateFeedFor } from './app/update-feed.ts';
import { pageReplayJob } from './windows/render-window.ts';
import type { RenderWindowKeeper } from './windows/render-window-keeper.ts';
import { ExportSignals } from './windows/export-signals.ts';
import { askLinks } from './windows/link-question.ts';
import { createSecondInstance } from './windows/second-instance.ts';
import {
  BOOT_BACKGROUND_FILE,
  DEFAULT_BOOT_BACKGROUND,
  DEFAULT_BOOT_TEXT,
  createBootBackground,
} from './files/boot-background.ts';
import type { BootBackground } from './files/boot-background.ts';
import { openFolder } from './files/open-folder.ts';
import { playVideo } from './files/play-video.ts';
import { trashItem } from './files/trash.ts';
import { defaultVideoFolder } from './files/video-folder.ts';
import { EVENT_CHANNEL, FRAME_PORT_CHANNEL } from './shared.ts';
import { acceptFramePorts } from './ipc/frame-channel.ts';
import {
  backgroundSwitches,
  backgroundWindowOptions,
  ignoreMouseInsideScreen,
  backgroundWindowsRequested,
  emulateFullScreen,
  showNow,
} from './windows/background-windows.ts';
import { secureWebPreferences, senderWindow } from './windows/window-access.ts';

/**
 * The bundle of the commands on a folder of styles, loaded when one runs or when the studio makes
 * a new folder: it carries the texts that explain such a folder, which the application does not.
 */
function loadStyleCommands(): Promise<typeof StyleCommands> {
  return import(pathToFileURL(path.join(here, 'style-commands.mjs')).href) as Promise<
    typeof StyleCommands
  >;
}

const here = path.dirname(fileURLToPath(import.meta.url));
const packaged = isPackagedBuild(app.isPackaged, process.defaultApp);
const appPaths = resolveAppPaths({
  isPackaged: packaged,
  resourcesPath: process.resourcesPath,
  repoRoot: path.resolve(here, '..', '..', '..'),
});

const backgroundWindows = backgroundWindowsRequested(packaged, process.env);
const overrides = developmentOverrides(packaged);
const devServer = parseDevServerUrl(overrides.devServerUrl);
const devTools = devToolsEnabled(process.argv, devServer);

// Windows groups the taskbar button and names notifications by this id.
if (process.platform === 'win32') app.setAppUserModelId(APP_USER_MODEL_ID);
const preload = path.join(here, 'preload.cjs');

/** Set once a second start came while this instance can show no window; see `restartIfAsked`. */
let restartAsked = false;
/** Whether the application is quitting (its window was closed or a quit was accepted). */
let ending = false;
/** Whether this process is past the point where a restart is looked at (`will-quit`, or `leave`). */
let leaving = false;
const command = parseCliArgs(
  applicationArguments(process.argv, process.defaultApp === true),
  process.cwd(),
);
if (command.kind === 'help') {
  process.stdout.write(CLI_USAGE);
  leave(CLI_EXIT_CODES.ok);
} else if (command.kind === 'error') {
  process.stderr.write(`${command.message}\nSee --help.\n`);
  leave(CLI_EXIT_CODES.usage);
}

/**
 * The commands on a folder of styles run beside a running application: they do not take the
 * single-instance lock, and Chromium's own folders (caches, logs) go to a scratch folder, so that
 * they touch nothing of the application's data.
 */
const styleCommand: StyleCommand | null = styleCommandOf(command);
const scratch = styleCommand === null ? null : scratchPath();
const settingsDir = overrides.userDataDir
  ? path.resolve(overrides.userDataDir)
  : app.getPath('userData');
if (scratch !== null) app.setPath('userData', scratch);
else if (overrides.userDataDir) app.setPath('userData', settingsDir);

if (styleCommand !== null && process.platform === 'linux') {
  const hasDisplay = Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
  const headless = process.argv.includes('--ozone-platform=headless');
  // Chromium chooses its display platform from its own command line before any script runs and
  // ends the process with 1 when there is none, so the one thing to do here is to say what to do
  // instead, before that happens, and end with the code of wrong arguments.
  if (!hasDisplay && (styleCommand.kind === 'style-preview' || !headless)) {
    process.stderr.write(
      styleCommand.kind === 'style-preview'
        ? 'There is no display to draw on: run --style-preview under xvfb-run (xvfb-run -a osu-replay-director --style-preview ...).\n'
        : 'There is no display: start the program with --ozone-platform=headless as its first argument (osu-replay-director --ozone-platform=headless --style-check <folder>), or run it under xvfb-run.\n',
    );
    leave(CLI_EXIT_CODES.usage);
  }
}

const appLog = createAppLog(app.getPath('logs'));
logUncaught(appLog);
logPageCrashes(appLog, app);
app.on('will-quit', () => appLog.flush());
const startupTimeline = createStartupTimeline(appLog);
watchChildProcesses(app, startupTimeline);
startupTimeline.mark('main script running');

// One instance per profile (the lock is tied to the userData folder): two instances would share
// and overwrite each other's library state. The command line needs the library to itself as well.
const isPrimaryInstance = styleCommand !== null || app.requestSingleInstanceLock();
startupTimeline.mark(
  styleCommand !== null
    ? 'style command: no single-instance lock needed'
    : isPrimaryInstance
      ? 'single-instance lock taken'
      : 'single-instance lock is held by another instance; this process quits',
);
if (!isPrimaryInstance) {
  if (command.kind === 'export') {
    process.stderr.write('osu-replay-director is running; close it to export from here.\n');
    leave(CLI_EXIT_CODES.failed);
  } else {
    app.quit();
  }
}
const secondInstance = createSecondInstance({
  mainWindow: () => mainWindow,
  leavingBecause: () => {
    if (command.kind === 'export') return 'command-line';
    return ending ? 'ending' : null;
  },
  restartWhenEnded: () => {
    restartAsked = true;
    // After the quit's last step nothing else will look at the request.
    if (leaving) restartIfAsked();
  },
  screens: () => ({
    all: screen.getAllDisplays().map((display) => display.bounds),
    primary: screen.getPrimaryDisplay().bounds,
  }),
  background: backgroundWindows,
  log: (message) => appLog.write('info', message),
});
/**
 * Starts the application again when a second start was refused for lack of a window. Called
 * when this process is about to end (its services are closed by then), with the lock given up
 * first so that the new process can take it.
 */
function restartIfAsked(): void {
  if (!restartAsked) return;
  restartAsked = false;
  app.releaseSingleInstanceLock();
  app.relaunch({ args: relaunchArguments(process.argv, process.defaultApp === true) });
}
app.on('will-quit', () => {
  leaving = true;
  restartIfAsked();
});
/**
 * Ends the process with `code`. `app.exit` skips `will-quit`, so a restart asked for is made
 * here; every exit of the main process goes through this.
 */
function leave(code: number): void {
  leaving = true;
  restartIfAsked();
  app.exit(code);
}
app.on('second-instance', (_event, argv) => secondInstance.requested(argv));

// Recent Chromium versions no longer fall back to software WebGL when no usable GPU is found
// (virtual machines, WSL), and the gameplay renderer needs WebGL 2; a GPU that works is still
// used. The page only ever loads the app's own content.
app.commandLine.appendSwitch('enable-unsafe-swiftshader');

// Chromium's fake audio output consumes the sound on a timer without opening the host's audio
// device, whose audio stack can leave the audio clock stalled or slow and fail timing-dependent
// checks. The audio still runs as usual; only nothing reaches the speakers.
if (process.env.ORD_MUTE_AUDIO === '1') {
  app.commandLine.appendSwitch('mute-audio');
  app.commandLine.appendSwitch('disable-audio-output');
}

if (backgroundWindows) {
  const existing = app.commandLine.getSwitchValue('disable-features');
  for (const [name, value] of backgroundSwitches(existing))
    app.commandLine.appendSwitch(name, value);
}

// Must run before the app is ready. `standard` and `secure` give ord:// URLs normal origins and a
// secure context; `stream` lets media elements play responses progressively; `corsEnabled` allows
// the cross-origin fetch() from the app's page (a different origin).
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
/**
 * A cold disk or a big library can take long, so the limit is only for a start that is stuck.
 * End-to-end tests shorten it, and a failed start is then reported on stderr, not in a message box.
 */
const testStartupLimit = packaged
  ? NaN
  : Number.parseInt(process.env.ORD_TEST_STARTUP_LIMIT_MS ?? '', 10);
/** An empty or non-positive value counts as not set. */
const limitIsTest = testStartupLimit > 0;
const STARTUP_LIMIT_MS = limitIsTest ? testStartupLimit : 10 * 60 * 1000;
/** The gates wait a little longer than the limit, so that a stuck start ends as a failed start, not as errors in the page. */
const GATE_SLACK_MS = 10_000;
const testQuitWait = packaged ? NaN : Number.parseInt(process.env.ORD_TEST_QUIT_WAIT_MS ?? '', 10);
const QUIT_WAIT_MS = testQuitWait > 0 ? testQuitWait : 10_000;
const startupClock = new StartupClock();
const dispatchGate = createStartupGate<Dispatch>(
  'The application',
  STARTUP_LIMIT_MS + GATE_SLACK_MS,
  startupClock,
);
const filesGate = createStartupGate<OrdRequestOptions>(
  'The library',
  STARTUP_LIMIT_MS + GATE_SLACK_MS,
  startupClock,
);
let bootBackground: BootBackground | null = null;
/** The services being built, until they are; the window may be closed meanwhile (see `before-quit`). */
let starting: Promise<unknown> | null = null;
/** A quit is waiting for the services that are still being built; nothing more is started then. */
let quitWaiting = false;
const holdServices = !packaged && process.env.ORD_TEST_HOLD_SERVICES === '1';
const testSystemTheme = packaged ? undefined : process.env.ORD_TEST_SYSTEM_THEME;
if (testSystemTheme === 'dark' || testSystemTheme === 'light') {
  nativeTheme.themeSource = testSystemTheme;
}
let cliExport: CliExport | null = null;
/** The render window while the export queue has work; null when tests stand in for it. */
let renderWindows: RenderWindowKeeper<BrowserWindow> | null = null;
const exportSignals = new ExportSignals(powerSaveBlocker, (text, error) =>
  appLog.warn(text, error),
);
const importSigns = new Set<() => void>();
/** What the loading page was told last: a page that loads later is told again. */
let linkWait: IpcEvents['library.linkWait'] = { wait: null };
const pages = appPages(devServer);

/**
 * Sends an event to the main frame of the app's windows (the main window and the render
 * window), and only while they show the app's page.
 */
function sendEvent<E extends IpcEventName>(event: E, payload: IpcEvents[E]): void {
  if (event === 'media.importProgress' || event === 'media.importDone') {
    for (const listener of importSigns) listener();
  }
  exportSignals.heard(event, payload);
  if (event === 'library.linkWait') linkWait = payload as typeof linkWait;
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
  if (event === 'exportWorker.wake') renderWindows?.wake();
  // The user's services do not reach a practising page; the window's own events do.
  const toMain = !practice.practising() || event.startsWith('window.');
  for (const window of [toMain ? mainWindow : null, renderWindows?.current ?? null]) {
    sendTo(window, event, payload);
  }
}

function sendTo<E extends IpcEventName>(
  window: BrowserWindow | null,
  event: E,
  payload: IpcEvents[E],
): void {
  if (!window || window.isDestroyed()) return;
  const frame = window.webContents.mainFrame;
  if (!isAppUrl(frame.url, devServer)) return;
  try {
    frame.send(EVENT_CHANNEL, event, payload);
  } catch (error) {
    // The frame can go away between the check and the send (a reload, for example).
    console.warn(`Could not send ${event}:`, error);
  }
}

const practice = new Practice({
  root: path.join(cacheDir, 'practice'),
  samples: appPaths.samples,
  build: (folders, user, emit, onServices) =>
    buildServices(
      practiceEnvironment(
        {
          ...servicesEnvironment(),
          dialogFolders: { 'add-asset': path.join(appPaths.samples, 'pictures') },
        },
        folders,
        user,
        emit,
        (color) => mainWindow?.setBackgroundColor(color),
        onServices,
      ),
    ),
  close: (started) => closeServices(started),
  send: (event, payload) => sendTo(mainWindow, event, payload),
  log: appLog,
});

const CLOSE_TIMEOUT_MS = 8000;
/** How long the page has to put its question on the screen once it says that it asks, ms. */
const CLOSE_ASKING_TIMEOUT_MS = 30_000;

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
const WINDOW_HEIGHT = 800;

function createWindow(): BrowserWindow {
  const displays = screen.getAllDisplays().map((display) => display.bounds);
  const primary = screen.getPrimaryDisplay().bounds;
  const window = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    show: false,
    title: 'osu-replay-director',
    icon: appPaths.icon,
    backgroundColor: bootBackground?.current() ?? DEFAULT_BOOT_BACKGROUND,
    ...backgroundWindowOptions(backgroundWindows, displays, primary, WINDOW_WIDTH, WINDOW_HEIGHT),
    webPreferences: secureWebPreferences(preload, { devTools }),
  });
  ignoreMouseInsideScreen(
    window,
    backgroundWindows,
    displays,
    primary,
    WINDOW_WIDTH,
    WINDOW_HEIGHT,
  );
  showNow(window, backgroundWindows);
  if (backgroundWindows) emulateFullScreen(window);
  startupTimeline.mark('window created and shown');

  window.on('enter-full-screen', () => sendEvent('window.fullScreenChanged', { on: true }));
  window.on('leave-full-screen', () => sendEvent('window.fullScreenChanged', { on: false }));

  exportSignals.setWindow(window);

  window.webContents.on('did-finish-load', () => sendEvent('library.linkWait', linkWait));

  window.webContents.on('before-input-event', (event, input) => {
    const action = windowKeyAction(input, devTools);
    if (!action) return;
    event.preventDefault();
    if (action === 'toggleFullScreen') window.setFullScreen(!window.isFullScreen());
    else window.webContents.toggleDevTools();
  });
  window.webContents.on('devtools-opened', () => {
    window.webContents.executeJavaScript(stopWarningScript()).catch(() => {});
  });
  // No menu bar either (Alt alone would show it): the app has its own controls.
  window.removeMenu();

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

  window.on('close', (event) => closeGuard.onClose(event, () => window.close()));
  watchPage(window.webContents, closeGuard);
  window.on('session-end', () => closeGuard.sessionEnds());
  loadMainPage(window.webContents, pages.main, startupTimeline);
  window.on('closed', () => {
    mainWindow = null;
    ending = true;
    // The hidden render window must not keep the application running.
    if (!cliExport) app.quit();
  });
  return window;
}

app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault());
});

app.on('window-all-closed', () => {
  // The command line ends by itself once its exports are done, and a style command once it has
  // written its result (its hidden window closes before that).
  if (!cliExport && styleCommand === null) app.quit();
});

const SHUTDOWN_TIMEOUT_MS = 3000;

// The running export is cancelled, scans are cancelled and the helper is asked
// to exit before the app does, but a scan stuck on a slow disk must not keep
// the app from quitting.
let shuttingDown = false;
let servicesClosed = false;
app.on('before-quit', (event) => {
  if (!services) {
    // The window was closed while the services were still being built: they are ended first,
    // like any others, once they exist.
    if (starting !== null) {
      event.preventDefault();
      ending = true;
      if (!quitWaiting) {
        quitWaiting = true;
        quitWhenStarted(starting, {
          boundMs: QUIT_WAIT_MS,
          started: () => services !== null,
          quit: () => app.quit(),
          exit: leave,
        });
      }
    }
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
  beforeQuit(
    event,
    closeGuard,
    () => {
      // A second quit request during the close question must not close the services twice.
      if (shuttingDown) return;
      shuttingDown = true;
      ending = true;
      void Promise.all([closeServices(started), practice.leave().catch(() => {})]).finally(() => {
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

function allowsNextJob(): boolean {
  return cliExport === null || cliExport.allowsNext();
}

/** The render window's keeper; there is always one on the command line. */
function renderer(): RenderWindowKeeper<BrowserWindow> {
  if (!renderWindows) throw new Error('No render window on this run.');
  return renderWindows;
}

async function runCommandLine(
  started: AppServices,
  exportCommand: Extract<typeof command, { kind: 'export' }>,
): Promise<void> {
  const run = new CliExport(exportCommand, {
    library: started.library,
    exports: started.exports,
    layoutPresets: started.layoutPresets,
    readFile: (file) => readFile(file, 'utf8'),
    refuseNewFolder: () => started.local.osuFolders.refuseNewFolder(),
    // The user's settings are the page's: the render window's page makes the job.
    replayJob: (replay, beatmap, layoutPreset, fps) =>
      pageReplayJob(
        renderer().ensure(),
        {
          replayId: replay.id,
          beatmap,
          ...(layoutPreset === undefined ? {} : { layoutPreset }),
          ...(fps === undefined ? {} : { fps }),
        },
        {
          onSign: (listener) => {
            importSigns.add(listener);
            return () => importSigns.delete(listener);
          },
        },
      ),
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
      void closeServices(started).finally(() => {
        leave(CLI_EXIT_CODES.cancelled);
      });
    }),
  );
  const code = await run.run();
  await closeServices(started);
  leave(code);
}

async function showMessageBox(options: Electron.MessageBoxOptions): Promise<number> {
  const { response } = mainWindow
    ? await dialog.showMessageBox(mainWindow, options)
    : await dialog.showMessageBox(options);
  return response;
}

function servicesEnvironment(): ServicesEnvironment {
  return {
    packaged,
    commandLine: command.kind === 'export',
    hold: holdServices,
    dataDir,
    cacheDir,
    settingsDir,
    logsFolder: app.getPath('logs'),
    workerFolder: here,
    helperExecutable: appPaths.helper,
    builtinSkins: appPaths.builtinSkins,
    builtinStyles: appPaths.builtinStyles,
    webDist: devServer ? null : appPaths.webDist,
    appVersion: app.getVersion(),
    platform: process.platform,
    encryption: lazyEncryption(() => keychainEncryption(safeStorage, process.platform)),
    defaultVideoFolder: defaultVideoFolder(app, overrides.videoDir),
    // Chromium's network stack, so that the system's proxy settings apply.
    fetch: (url, init) => net.fetch(url, init),
    updateFetch: updateFeedFor(packaged, process.env),
    emit: sendEvent,
    askLinks:
      command.kind === 'export'
        ? undefined
        : (question) =>
            startupClock.outside(() => askLinks(question, showMessageBox, () => app.quit())),
    log: appLog,
    folderStarter: async () => (await loadStyleCommands()).starterFolder,
    lookStarter: async () => (await loadStyleCommands()).lookStarterFolder,
    trashItem: (item) =>
      trashItem(
        item,
        (p) => shell.trashItem(p),
        packaged ? undefined : process.env.ORD_TEST_TRASH_DIR,
      ),
    openFolder: (folder) => openFolder(folder, (p) => shell.openPath(p)),
    dialogs: {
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
    pickFolder: async (title) => {
      const options = { title, properties: ['openDirectory' as const] };
      const result = mainWindow
        ? await dialog.showOpenDialog(mainWindow, options)
        : await dialog.showOpenDialog(options);
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
    showInFolder: (file) => shell.showItemInFolder(file),
    playVideo: (file) => playVideo(file, (p) => shell.openPath(p)),
    isFullScreen: () => mainWindow?.isFullScreen() ?? false,
    setFullScreen: (on) => mainWindow?.setFullScreen(on),
    answerClose: (answer) => closeGuard.answer(answer),
    setBackground: async (color, text, system) => {
      mainWindow?.setBackgroundColor(color);
      await bootBackground?.remember(color, text, system).catch((error: unknown) => {
        // Only the next start's first colour is lost: the page works as it is.
        appLog.warn('The window background colour could not be kept.', error);
      });
    },
    allowsNextJob,
    renderWindow: { preload, pageUrl: pages.render, background: backgroundWindows },
    quitWaiting: () => quitWaiting,
    onServices: (built) => {
      services = built;
    },
    onRenderWindows: (keeper) => {
      renderWindows = keeper;
    },
    practice,
  };
}

async function startServices(): Promise<AppServices> {
  const built = await buildServices(servicesEnvironment());
  const { started, dispatch, files } = built;
  if (command.kind !== 'export') {
    practice.setUser(built);
    void practice.removeLeftovers();
  }
  await exportSignals.begin(started.settings, started.exports);
  filesGate.open(files);
  startupTimeline.mark('services built');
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
    startupTimeline.mark('ready');
    if (styleCommand !== null) {
      // A bundle of its own, so that the application does not carry the style commands.
      const commands = await loadStyleCommands();
      await commands.runStyleCommand(styleCommand, {
        packaged,
        webDist: devServer ? null : appPaths.webDist,
        builtinStyles: appPaths.builtinStyles,
        devServer,
        appVersion: app.getVersion(),
        settingsDir,
        scratch: scratch as string,
        exit: leave,
      });
      return;
    }
    // Before any window: no application menu at all.
    Menu.setApplicationMenu(null);
    bootBackground = await createBootBackground(
      path.join(settingsDir, BOOT_BACKGROUND_FILE),
      () => nativeTheme.shouldUseDarkColors,
    );
    installEarlyHandlers({
      devServer,
      files: {
        webDist: devServer ? null : appPaths.webDist,
        background: () => bootBackground?.current() ?? DEFAULT_BOOT_BACKGROUND,
        text: () => bootBackground?.currentText() ?? DEFAULT_BOOT_TEXT,
        services: filesGate,
        instead: () => practice.files(),
      },
      dispatch: startupDispatch(dispatchGate),
      route: (from) => practice.dispatchFor(from),
      windows: () => ({ main: mainWindow, render: renderWindows?.current ?? null }),
    });
    if (command.kind === 'export') {
      const started = await startServices();
      await runCommandLine(started, command);
      return;
    }
    mainWindow = createWindow();
    secondInstance.windowCreated();
    // The scratch folders style commands leave behind are removed by whichever start comes next.
    sweepStaleScratch();
    const building = startServices();
    starting = building;
    await withinLimit(building, 'The library', STARTUP_LIMIT_MS, startupClock);
  })
  .catch((error: unknown) =>
    failStart(error, {
      log: appLog,
      logs: appLog.folder,
      // The command line may have failed with a job running: cancel it and save the queue.
      closeServices: () => (services ? closeServices(services) : Promise.resolve()),
      showError:
        command.kind === 'export' || styleCommand !== null || limitIsTest
          ? null
          : (title, message) => dialog.showErrorBox(title, message),
      exit: (outcome) => leave(CLI_EXIT_CODES[outcome]),
    }),
  );
