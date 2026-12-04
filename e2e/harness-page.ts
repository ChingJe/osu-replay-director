/**
 * Opens a page the tests wrote for themselves (a folder of `packages/web/test/` with an
 * `index.html`) in Electron: built with Vite, shown in one window on the virtual display, with
 * WebGL through SwiftShader so that what is drawn is the same on every machine. The page's errors
 * are collected. Used by the tests that draw scenes without the studio around them.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';
import type { Page } from 'playwright';
import { build } from 'vite';
import { closeOrKill } from '../test-support/close-app.ts';
import { launchDrawing } from './launch.ts';
import { backgroundSwitches } from '../packages/desktop/src/windows/background-windows.ts';
import {
  assertSafeDisplay,
  displaySwitches,
  GPU_REQUEST,
  x11Environment,
} from '../test-support/e2e-display.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Chromium flags: WebGL through SwiftShader, so that the scenes draw with the WebGL renderer (and
 * its filters) on machines without a GPU, as in CI under `xvfb-run`.
 */
const GPU_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

/** The main process of the harness: one window showing the built page. */
const MAIN_SCRIPT = `
const { app, BrowserWindow, screen } = require('electron');
app.whenReady().then(() => {
  const background = process.env.ORD_TEST_BACKGROUND_WINDOWS === '1';
  // Placed as background-windows.ts places the application's windows: at the top-left of the
  // first non-primary screen when the window fits in it (and then ignoring the mouse), else left of every screen.
  const bounds = screen.getAllDisplays().map((display) => display.bounds);
  const p = screen.getPrimaryDisplay().bounds;
  const other = bounds.find((b) => b.x !== p.x || b.y !== p.y || b.width !== p.width || b.height !== p.height);
  const second = other && other.width >= 640 && other.height >= 400 ? other : undefined;
  const lefts = bounds.map((b) => b.x);
  const tops = bounds.map((b) => b.y);
  const position = second
    ? { x: second.x, y: second.y }
    : { x: Math.min(...lefts) - 640 - 200, y: Math.min(...tops) };
  const window = new BrowserWindow({
    width: 640,
    height: 400,
    show: !background,
    skipTaskbar: background,
    // Fully transparent from creation, as the application's background windows are on Windows
    // (see background-windows.ts); ignored elsewhere.
    ...(background ? { opacity: 0 } : {}),
    ...(background ? position : {}),
  });
  if (background && second) window.setIgnoreMouseEvents(true);
  if (background) window.once('ready-to-show', () => window.showInactive());
  window.loadFile(process.env.ORD_SCENE_HARNESS);
});
app.on('window-all-closed', () => app.quit());
`;

export interface HarnessPage {
  readonly page: Page;
  /** What the page logged as an error or threw, in order. */
  readonly errors: string[];
  close(): Promise<void>;
}

/** Builds the page of `folder` (under `packages/web/test/`) and opens it. */
export async function openHarness(folder: string, ready: string): Promise<HarnessPage> {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'ord-harness-'));
  const pageDir = path.join(tempDir, 'page');
  await build({
    configFile: false,
    root: path.join(root, 'packages', 'web', 'test', folder),
    base: './',
    logLevel: 'warn',
    build: { outDir: pageDir, emptyOutDir: true, chunkSizeWarningLimit: 4000 },
  });
  const mainScript = path.join(tempDir, 'main.cjs');
  await writeFile(mainScript, MAIN_SCRIPT);
  const desktopDir = path.join(root, 'packages', 'desktop');
  const executablePath = createRequire(path.join(desktopDir, 'package.json'))('electron') as string;
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env))
    if (value !== undefined && key !== 'ELECTRON_RUN_AS_NODE') env[key] = value;
  env.ORD_SCENE_HARNESS = path.join(pageDir, 'index.html');
  if (process.platform === 'win32') env.ORD_TEST_BACKGROUND_WINDOWS = '1';
  // The same Chromium switches as the application's own background windows.
  const backgroundArgs =
    env.ORD_TEST_BACKGROUND_WINDOWS === '1'
      ? backgroundSwitches('').map(([name, value]) => (value ? `--${name}=${value}` : `--${name}`))
      : [];
  assertSafeDisplay();
  const { app, page } = await launchDrawing(() =>
    electron.launch({
      executablePath,
      // The pixel comparisons here are tuned on SwiftShader, so ORD_E2E_GPU does not apply.
      args: [
        ...displaySwitches({ ...process.env, [GPU_REQUEST]: '0' }),
        ...GPU_ARGS,
        ...backgroundArgs,
        mainScript,
      ],
      env: x11Environment(env),
      cwd: root,
    }),
  );
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.waitForFunction(ready);
  return {
    page,
    errors,
    async close() {
      await closeOrKill(app);
      await rm(tempDir, { recursive: true, force: true });
    },
  };
}
