import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from 'playwright';
import {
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
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('about:blank');
  const renderer = await win.webContents.executeJavaScript(\`(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return 'no WebGL 2';
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  })()\`);
  console.log('ORD_RENDERER=' + renderer);
  app.quit();
});
`;

/** Starts a throwaway app and returns the WebGL renderer it got. */
async function probeRenderer(): Promise<string> {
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
    const proc = app.process();
    let out = '';
    proc.stdout?.on('data', (chunk: Buffer) => (out += chunk.toString()));
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 30_000);
      proc.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
    await app.close().catch(() => {});
    return /ORD_RENDERER=(.*)/.exec(out)?.[1]?.trim() ?? 'unknown (the probe printed nothing)';
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * Vitest global setup of the end-to-end tests: with `ORD_E2E_GPU=1`, says which renderer the tests will draw with, so that a silent fallback
 * to the software renderer shows. Never fails the run.
 */
export default async function reportRenderer(): Promise<void> {
  if (process.env[GPU_REQUEST] !== '1') return;
  const problem = gpuProblem(process.platform, process.env);
  if (problem !== null) {
    console.warn(`${GPU_REQUEST}: ${problem}; the tests use the software renderer.`);
    return;
  }
  try {
    const renderer = await probeRenderer();
    const soft = /swiftshader|llvmpipe|software/i.test(renderer);
    console.info(`${GPU_REQUEST}: WebGL renderer: ${renderer}`);
    if (!onHostGpu() || soft) {
      console.warn(
        `${GPU_REQUEST}: the host GPU is not in use; the tests use the software renderer.`,
      );
    }
  } catch (error) {
    console.warn(`${GPU_REQUEST}: the renderer probe failed (${String(error)}).`);
  }
}
