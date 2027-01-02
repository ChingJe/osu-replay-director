// Starts the built desktop app for an end-to-end test, with its own
// temporary data folders, and collects the page's console errors.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from 'playwright';
import { SETTINGS_FORMAT } from '../packages/core/src/index.ts';
import type { ImportResult, IpcChannel, IpcRequest, IpcResponse, IpcResult } from '@ord/core';
import type { ConsoleMessage, ElectronApplication, Page } from 'playwright';
import { AUDIO_SWITCHES } from '../test-support/audio-clock.ts';
import { appProcessId, closeOrKill } from './close-app.ts';
import { displaySwitches, hostGpuEnvironment } from '../test-support/e2e-display.ts';
import { desktopDir, electronEnvironment, electronExecutable, repoRoot } from './electron-env.ts';
import { allowRenderSwitches, setRenderSwitches } from './render-switches.ts';

export const screenshotDir = path.join(repoRoot, 'test-results', 'e2e');

/** Calls `channel` from `page` through its `window.ord` and answers the result as it came. */
export async function invokeResult<C extends IpcChannel>(
  page: Page,
  channel: C,
  request: IpcRequest<C>,
): Promise<IpcResult<IpcResponse<C>>> {
  const result = await page.evaluate(({ name, body }) => window.ord!.invoke(name, body), {
    name: channel as IpcChannel,
    body: request as IpcRequest<IpcChannel>,
  });
  return result as IpcResult<IpcResponse<C>>;
}

/** Calls `channel` from `page` and answers its value; throws when the call fails. */
export async function invoke<C extends IpcChannel>(
  page: Page,
  channel: C,
  request: IpcRequest<C>,
): Promise<IpcResponse<C>> {
  const result = await invokeResult(page, channel, request);
  if (!result.ok) throw new Error(`${channel}: ${result.error.code} ${result.error.message}`);
  return result.value;
}

/** The hidden file input that holds the files a test drops on the page. */
const DROPPED_FILES = 'e2e-dropped-files';

/**
 * Puts `paths` in a hidden file input of `page`: real `File`s from the file system, as a drop
 * gives them, whose paths only the preload reads.
 */
async function stageFiles(page: Page, paths: string[]): Promise<void> {
  await page.evaluate((id) => {
    if (document.getElementById(id) !== null) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.id = id;
    input.hidden = true;
    document.body.append(input);
  }, DROPPED_FILES);
  await page.setInputFiles(`#${DROPPED_FILES}`, paths);
}

/**
 * Imports files into the library from `page` as a drop on it does: the preload sends their paths
 * (`OrdBridge.dropFiles`), the main process names them by tokens, which `library.import` takes.
 * Fails when any file is refused.
 */
export async function importFiles(page: Page, paths: string[]): Promise<IpcResult<ImportResult[]>> {
  await stageFiles(page, paths);
  return page.evaluate(async (id) => {
    const input = document.getElementById(id) as HTMLInputElement;
    const files = [...(input.files ?? [])];
    input.remove();
    const dropped = await window.ord!.dropFiles(files);
    if (!dropped.ok) return dropped;
    const refused = dropped.value.find((entry) => !entry.ok);
    if (refused !== undefined && !refused.ok) return { ok: false as const, error: refused.error };
    const tokens = dropped.value.flatMap((entry) => (entry.ok ? [entry.token] : []));
    return window.ord!.invoke('library.import', { tokens });
  }, DROPPED_FILES);
}

/** A token for the `.ordlayout` file at `file`, dropped on `page` (`OrdBridge.dropLayoutPresetFile`). */
export async function dropLayoutPresetFile(page: Page, file: string): Promise<string> {
  await stageFiles(page, [file]);
  const result = await page.evaluate(async (id) => {
    const input = document.getElementById(id) as HTMLInputElement;
    const [dropped] = [...(input.files ?? [])];
    input.remove();
    return window.ord!.dropLayoutPresetFile(dropped!);
  }, DROPPED_FILES);
  if (!result.ok)
    throw new Error(`layoutPresets.dropFile: ${result.error.code} ${result.error.message}`);
  return result.value;
}

export interface LaunchedApp {
  app: ElectronApplication;
  page: Page;
  /** Temporary folder holding the library and the Chromium layout preset; removed by `close`. */
  tempDir: string;
  dataDir: string;
  /** Console errors and uncaught page errors seen so far. */
  consoleErrors: string[];
  /** Console errors matching this are expected and not collected. */
  ignoreConsole: ((message: ConsoleMessage) => boolean) | null;
  close(): Promise<void>;
  /**
   * Quits the app and starts it again on the same folders (what it saved is kept); `between` runs
   * while the app is closed (to change a file it watches).
   */
  restart(between?: () => Promise<void>): Promise<LaunchedApp>;
}

async function writeEmptySettings(folder: string): Promise<void> {
  const empty = { format: SETTINGS_FORMAT, version: 1, kind: 'machine', settings: {} };
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, 'machine-settings.json'), JSON.stringify(empty), {
    flag: 'wx',
  }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'EEXIST') throw error;
  });
}

/**
 * Launches the app. `prepare` runs before the launch with the temporary
 * folder, e.g. to put files into the library; `env` gives more environment
 * variables for the app (for example `ORD_STABLE_PATH`). The app never sees
 * the machine's own osu! folders: unless `env` names others, the osu!
 * folders point at a folder that does not exist, and the cache is temporary. `args` are more
 * command-line switches for the app (for example `--devtools`). The app has settings already, so
 * that the library does not offer the tutorials; with `firstStart` it finds nothing of its own.
 */
export async function launchApp(
  prepare?: (paths: { tempDir: string; dataDir: string }) => Promise<void>,
  env: (paths: { tempDir: string; dataDir: string }) => Record<string, string> = () => ({}),
  args: string[] = [],
  { firstStart = false }: { firstStart?: boolean } = {},
): Promise<LaunchedApp> {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'ord-e2e-'));
  await prepare?.({ tempDir, dataDir: path.join(tempDir, 'library') });
  if (!firstStart) await writeEmptySettings(path.join(tempDir, 'user-data'));
  return start(tempDir, env, args);
}

/** The app's executable (Electron) and the folder of its package, for starting it. */
export const appLaunch = {
  // A getter: asking downloads Electron when it is missing, and unit tests import this module.
  get executablePath() {
    return electronExecutable();
  },
  appDir: desktopDir,
  cwd: repoRoot,
};

/**
 * The environment the app runs in on the folders of `tempDir` (see `launchApp`), with `extra`
 * on top.
 */
export function appEnvironment(
  tempDir: string,
  extra: Record<string, string>,
): Record<string, string> {
  return electronEnvironment(
    {
      ORD_DATA_DIR: path.join(tempDir, 'library'),
      ORD_USER_DATA_DIR: path.join(tempDir, 'user-data'),
      ORD_CACHE_DIR: path.join(tempDir, 'cache'),
      ORD_STABLE_PATH: path.join(tempDir, 'no-osu'),
      ORD_LAZER_PATH: path.join(tempDir, 'no-osu'),
      // Exported videos go to the temporary folder, never the user's Videos folder.
      ORD_VIDEO_DIR: path.join(tempDir, 'videos'),
      // Deleted items go to a folder of the test, never the machine's trash.
      ORD_TEST_TRASH_DIR: path.join(tempDir, 'trash'),
      ...hostGpuEnvironment(),
      ...extra,
      // Tests must stay silent and independent of the host's audio device; the audio still runs
      // (see `AUDIO_SWITCHES`).
      ORD_MUTE_AUDIO: '1',
    },
    ['ORD_DEV_SERVER_URL'],
  );
}

/**
 * How long a launched window may take to draw its first frame before the launch is given up, ms.
 * An ordinary launch has drawn it within a second, even on a busy machine.
 */
const FIRST_FRAME_TIMEOUT_MS = 20_000;

/** How many times a launch is made when its window never draws a frame. */
const LAUNCH_ATTEMPTS = 3;

/**
 * Starts an app with `launch` and gives its first window once that has drawn a frame. About one
 * launch in 300 on Windows (several apps starting at once) ends with a window that never draws:
 * Chromium's compositor of the new window never makes a first frame, so the page's animation
 * frames never come, and nothing done to the window afterwards (showing it, resizing it,
 * repainting it) wakes it. Playwright's actions wait for
 * animation frames (a click is not made before the element has been stable for two), so such a
 * window shows as a 30 second timeout at the first click of a test. The only way out is another
 * launch: the app has done nothing yet, so it is closed and started again, up to
 * `LAUNCH_ATTEMPTS` times in all.
 */
export async function launchDrawing(
  launch: () => Promise<ElectronApplication>,
): Promise<{ app: ElectronApplication; page: Page }> {
  for (let attempt = 1; ; attempt += 1) {
    const app = await launch();
    // Asked while the app surely answers, for `closeOrKill`.
    appProcessId(app).catch(() => {});
    let kept = false;
    try {
      // A window that cannot even be found is not the fault described above: it is not made
      // again (the same launch would fail the same way and a retry would only hide why), so
      // its error goes up, after the app is gone.
      const page = await app.firstWindow();
      const drawn = await page
        .waitForFunction(frameHasPassed, undefined, { timeout: FIRST_FRAME_TIMEOUT_MS })
        .then(
          () => true,
          () => false,
        );
      if (drawn) {
        kept = true;
        return { app, page };
      }
    } finally {
      // The old process must be gone before the next launch: a live one holds the app's
      // single-instance lock, and the new app would quit at once.
      if (!kept) await closeOrKill(app);
    }
    if (attempt >= LAUNCH_ATTEMPTS) {
      throw new Error(
        `The app's window drew no frame in ${FIRST_FRAME_TIMEOUT_MS} ms, in each of ${LAUNCH_ATTEMPTS} launches.`,
      );
    }
    console.warn(
      `The app's window drew no frame in ${FIRST_FRAME_TIMEOUT_MS} ms; launching again.`,
    );
  }
}

/**
 * Runs in the page (it must not use anything outside itself): asks for an animation frame the
 * first time it is called, and answers whether that frame has come. `waitForFunction` calls it
 * once at once and then again at each frame, so it answers false before the first frame and
 * true after it, and never at all when no frame comes.
 */
export function frameHasPassed(): boolean {
  const state = globalThis as unknown as { __frameAsked?: boolean; __framePassed?: boolean };
  if (state.__frameAsked !== true) {
    state.__frameAsked = true;
    requestAnimationFrame(() => {
      state.__framePassed = true;
    });
  }
  return state.__framePassed === true;
}

/**
 * How long the interface may take, after the window has drawn its loading page, to have drawn the
 * library and taken the loading page away, ms. The services (the library) are built meanwhile.
 */
export const INTERFACE_TIMEOUT_MS = 30_000;

/**
 * Runs in the page (it must not use anything outside itself): whether the loading page the
 * window starts with has gone or is fading out, which it does once the library has drawn.
 */
export function loadingPageHasLeft(): boolean {
  const boot = document.getElementById('boot');
  return boot === null || boot.classList.contains('is-leaving');
}

/** Starts the app on the folders of `tempDir`. */
async function start(
  tempDir: string,
  env: (paths: { tempDir: string; dataDir: string }) => Record<string, string>,
  extraArgs: string[],
): Promise<LaunchedApp> {
  const dataDir = path.join(tempDir, 'library');
  const { executablePath } = appLaunch;
  const appEnv = appEnvironment(tempDir, env({ tempDir, dataDir }));

  const { app, page } = await launchDrawing(() =>
    electron.launch({
      executablePath,
      args: [...displaySwitches(), ...AUDIO_SWITCHES, ...extraArgs, desktopDir],
      env: appEnv,
      cwd: repoRoot,
    }),
  );
  allowRenderSwitches(app);
  // The preview draws at the display's rate up to 60; the tests compare its frames with the export's at
  // 60 fps, whatever the machine's display runs at.
  await page.addInitScript(() => {
    window.__ordTestPreviewRate = 60;
  });
  await page.evaluate(() => {
    window.__ordTestPreviewRate = 60;
  });
  if (process.env.ORD_FINGERPRINT_DIR) {
    // A fingerprint holds the hash of every drawn frame, of the exports of every test.
    await setRenderSwitches(page, { ordTestHashFrames: 'all' });
  }
  // The window shows its loading page while the services are built; a test starts when the app is
  // ready for it, as it was when the window was shown only after the page had drawn.
  await page.waitForFunction(loadingPageHasLeft, undefined, { timeout: INTERFACE_TIMEOUT_MS });
  const launched: LaunchedApp = {
    app,
    page,
    tempDir,
    dataDir,
    consoleErrors: [],
    ignoreConsole: null,
    async close() {
      await closeOrKill(app);
      await rm(tempDir, { recursive: true, force: true });
    },
    async restart(between) {
      // Already closed when the test closed the window itself.
      await closeOrKill(app);
      await between?.();
      return start(tempDir, env, extraArgs);
    },
  };
  page.on('console', (message) => {
    if (message.type() === 'error' && !launched.ignoreConsole?.(message))
      launched.consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => launched.consoleErrors.push(`pageerror: ${error.message}`));
  await page.waitForLoadState('domcontentloaded');
  return launched;
}

/** Replaces the native file dialog, which automated tests cannot operate, with a fixed answer. */
export async function answerImportDialog(app: ElectronApplication, files: string[]): Promise<void> {
  await app.evaluate(({ dialog }, paths) => {
    dialog.showOpenDialog = (async () => ({
      canceled: false,
      filePaths: paths,
    })) as typeof dialog.showOpenDialog;
  }, files);
}
