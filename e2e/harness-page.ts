/**
 * Opens a page the tests wrote for themselves (a folder of `packages/web/test/` with an
 * `index.html`) in Electron: built with Vite, shown in one window on the virtual display, with
 * WebGL through SwiftShader so that what is drawn is the same on every machine. The page's errors
 * are collected. Used by the tests that draw scenes without the studio around them.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from 'playwright';
import type { Page } from 'playwright';
import { build } from 'vite';
import { closeOrKill } from './close-app.ts';
import { launchDrawing } from './launch.ts';
import {
  backgroundSwitches,
  invisibleWindowOptions,
} from '../packages/desktop/src/windows/background-windows.ts';
import { displaySwitches, GPU_REQUEST } from '../test-support/e2e-display.ts';
import { electronEnvironment, electronExecutable, repoRoot } from './electron-env.ts';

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
  const hidden = background ? ${JSON.stringify(invisibleWindowOptions(true, 640, 400))} : {};
  // The default menu bar is part of what a frame holds here, so the content is measured in a framed window.
  const framed = hidden.frame === false ? new BrowserWindow({ width: 640, height: 400, show: false }) : undefined;
  const [width, height] = framed ? framed.getContentSize() : [640, 400];
  const window = new BrowserWindow({
    show: !background,
    skipTaskbar: background,
    // As the application's background windows (see background-windows.ts).
    ...hidden,
    width,
    height,
    ...(background ? position : {}),
  });
  framed?.destroy();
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
    root: path.join(repoRoot, 'packages', 'web', 'test', folder),
    base: './',
    logLevel: 'warn',
    build: { outDir: pageDir, emptyOutDir: true, chunkSizeWarningLimit: 4000 },
  });
  const mainScript = path.join(tempDir, 'main.cjs');
  await writeFile(mainScript, MAIN_SCRIPT);
  const env = electronEnvironment({ ORD_SCENE_HARNESS: path.join(pageDir, 'index.html') });
  // The same Chromium switches as the application's own background windows.
  const backgroundArgs =
    env.ORD_TEST_BACKGROUND_WINDOWS === '1'
      ? backgroundSwitches('').map(([name, value]) => (value ? `--${name}=${value}` : `--${name}`))
      : [];
  const { app, page } = await launchDrawing(() =>
    electron.launch({
      executablePath: electronExecutable(),
      // The pixel comparisons here are tuned on SwiftShader, so ORD_E2E_GPU does not apply.
      args: [
        ...displaySwitches({ ...process.env, [GPU_REQUEST]: '0' }),
        ...GPU_ARGS,
        ...backgroundArgs,
        mainScript,
      ],
      env,
      cwd: repoRoot,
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
