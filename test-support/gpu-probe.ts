import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from 'playwright';
import type { ElectronApplication } from 'playwright';
import {
  assertSafeDisplay,
  displaySwitches,
  gpuProblem,
  GPU_REQUEST,
  hostGpuEnvironment,
  onHostGpu,
  x11Environment,
} from './e2e-display.ts';

/** The WebGL renderer string of a hidden page: what the app's pictures are drawn with. */
const PROBE_MAIN = `
const { app, BrowserWindow } = require('electron');
globalThis.ordRenderer = app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('about:blank');
  return win.webContents.executeJavaScript(\`(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return 'no WebGL 2';
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  })()\`);
});
`;

/** Closes the app, and kills it when it does not close in time (a hung GPU process). */
async function closeOrKill(app: ElectronApplication): Promise<void> {
  const proc = app.process();
  const closed = await Promise.race([
    app.close().then(
      () => true,
      () => true,
    ),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 10_000).unref()),
  ]);
  if (closed) return;
  // The app's own children (the GPU process among them) are in its group when it leads one.
  try {
    if (proc.pid !== undefined) process.kill(-proc.pid, 'SIGKILL');
  } catch {
    proc.kill('SIGKILL');
  }
}

/** Starts a throwaway app and returns the WebGL renderer it got. */
async function probeRenderer(): Promise<string> {
  assertSafeDisplay();
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ord-gpu-probe-'));
  try {
    const main = path.join(dir, 'main.cjs');
    await writeFile(main, PROBE_MAIN);
    const executablePath = createRequire(
      path.join(process.cwd(), 'packages', 'desktop', 'package.json'),
    )('electron') as string;
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env))
      if (value !== undefined && key !== 'ELECTRON_RUN_AS_NODE') env[key] = value;
    const app = await electron.launch({
      executablePath,
      args: [...displaySwitches(), '--mute-audio', '--enable-unsafe-swiftshader', main],
      env: x11Environment({ ...env, ...hostGpuEnvironment() }),
    });
    try {
      const renderer = app.evaluate(() => (globalThis as { ordRenderer?: unknown }).ordRenderer);
      const limit = new Promise<string>((resolve) =>
        setTimeout(() => resolve('unknown (the probe timed out)'), 30_000).unref(),
      );
      return await Promise.race([renderer.then(String), limit]);
    } finally {
      await closeOrKill(app);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * Vitest global setup of the end-to-end tests: with `ORD_E2E_GPU=1`, says which renderer the tests will draw with, so that a silent
 * fallback to the software renderer shows. Never fails the run.
 */
export default async function reportRenderer(): Promise<void> {
  if (process.env[GPU_REQUEST] !== '1') return;
  const problem = gpuProblem(process.platform, process.env);
  if (problem !== null) {
    console.warn(`${GPU_REQUEST}: ${problem}; the tests use the default renderer.`);
    return;
  }
  try {
    const renderer = await probeRenderer();
    const soft = /swiftshader|llvmpipe|software|warp|basic render/i.test(renderer);
    console.info(`${GPU_REQUEST}: WebGL renderer: ${renderer}`);
    if (!onHostGpu() || soft) {
      console.warn(
        `${GPU_REQUEST}: the host GPU is not in use; the tests use the default renderer.`,
      );
    }
  } catch (error) {
    console.warn(`${GPU_REQUEST}: the renderer probe failed (${String(error)}).`);
  }
}
