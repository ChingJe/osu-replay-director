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

/** The application's log (Electron's `logs` folder); what went wrong is written here. */
const appLog = createAppLog(app.getPath('logs'));
logUncaught(appLog);
logPageCrashes(appLog, app);
app.on('will-quit', () => appLog.flush());
/** The steps of the start, each written to the log with the time since the process began. */
const startupTimeline = createStartupTimeline(appLog);
watchChildProcesses(app, startupTimeline);
startupTimeline.mark('main script running');

// One instance per profile (the lock is tied to the userData folder): two
// instances would share and overwrite each other's library state. A second
// launch hands over to the running instance, which brings its window forward.
// The command line needs the library to itself as well.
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

let mainWindow: BrowserWindow | null = null;
let services: AppServices | null = null;
/**
 * How long the services may take to be built, ms: a cold disk or a big library can take long, and
 * the window shows its loading page meanwhile, so the limit is only for a start that is stuck.
 * End-to-end tests shorten it (`ORD_TEST_STARTUP_LIMIT_MS`, never in a packaged build), and then
 * a failed start is reported on stderr instead of in a message box.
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
/** How long a quit waits for services that are still being built, ms. */
const QUIT_WAIT_MS = testQuitWait > 0 ? testQuitWait : 10_000;
/**
 * The window is shown before the services are built, so what depends on them waits at these
 * gates: the page's IPC calls for the dispatcher, its `ord://` requests for the file server's
 * options. A wait that runs out answers with an error saying so (see startup-gate.ts).
 */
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
/** The background colour of the last run, for the window and the loading page (read before the window is made). */
let bootBackground: BootBackground | null = null;
/** The services being built, until they are; the window may be closed meanwhile (see `before-quit`). */
let starting: Promise<unknown> | null = null;
/** A quit is waiting for the services that are still being built; nothing more is started then. */
let quitWaiting = false;
/**
 * End-to-end tests hold the services back (never in a packaged build) to look at the window
 * while they are not there yet; `ordTestReleaseServices()` lets them start.
 */
const holdServices = !packaged && process.env.ORD_TEST_HOLD_SERVICES === '1';
/**
 * End-to-end tests set the system's light or dark setting the app sees (never in a packaged
 * build), to start the app under the setting that the last run did not have.
 */
const testSystemTheme = packaged ? undefined : process.env.ORD_TEST_SYSTEM_THEME;
if (testSystemTheme === 'dark' || testSystemTheme === 'light') {
  nativeTheme.themeSource = testSystemTheme;
}
/** The command line's run, when started with `--export`. */
let cliExport: CliExport | null = null;
/** The render window while the export queue has work; null when tests stand in for it. */
let renderWindows: RenderWindowKeeper<BrowserWindow> | null = null;
const exportSignals = new ExportSignals(powerSaveBlocker, (text, error) =>
  appLog.warn(text, error),
);
/** Who wants to know that a file is being brought into the library (the wait for a command line job's page). */
const importSigns = new Set<() => void>();
/** What the loading page was told last: a page that loads later is told again. */
let linkWait: IpcEvents['library.linkWait'] = { wait: null };
/** The pages the windows load. */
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
  // Shown at once, with the loading page the page's HTML starts with (index.html).
  showNow(window, backgroundWindows);
  if (backgroundWindows) emulateFullScreen(window);
  startupTimeline.mark('window created and shown');

  // The page follows the window's full screen (the player's fullscreen button shows it, and its
  // Esc leaves it), whether F11 or the page itself changed it.
  window.on('enter-full-screen', () => sendEvent('window.fullScreenChanged', { on: true }));
  window.on('leave-full-screen', () => sendEvent('window.fullScreenChanged', { on: false }));

  exportSignals.setWindow(window);

  window.webContents.on('did-finish-load', () => sendEvent('library.linkWait', linkWait));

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

  // Closing waits for the page to write what it still holds.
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

/** How long quitting waits for the export queue, the scans and the helper to end. */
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
  // The page writes what it holds first.
  beforeQuit(
    event,
    closeGuard,
    () => {
      // A second quit request during the close question must not close the services twice.
      if (shuttingDown) return;
      shuttingDown = true;
      ending = true;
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

/** Builds the services and what stands on them (see build-services.ts), and lets the waiting calls of the page through. */
async function startServices(): Promise<AppServices> {
  const { started, dispatch, files } = await buildServices({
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
  });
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
      },
      dispatch: startupDispatch(dispatchGate),
      windows: () => ({ main: mainWindow, render: renderWindows?.current ?? null }),
    });
    if (command.kind === 'export') {
      const started = await startServices();
      await runCommandLine(started, command);
      return;
    }
    // The window is shown while the services are built, with the loading page.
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
