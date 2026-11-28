import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from 'playwright';
import { settlesWithin } from './timing.ts';
import type { ElectronApplication } from 'playwright';
import {
  AUDIO_SWITCHES,
  audioClockProblem,
  audioClockScript,
  type AudioClockReading,
} from './audio-clock.ts';
import {
  assertSafeDisplay,
  displaySwitches,
  gpuProblem,
  GPU_REQUEST,
  hostGpuEnvironment,
  onHostGpu,
  x11Environment,
} from './e2e-display.ts';

/**
 * The main script of the probe app: opens a hidden page and reads what the tests depend on, the
 * WebGL renderer the pictures are drawn with and the sound clock.
 */
const PROBE_MAIN = `
const { app, BrowserWindow } = require('electron');
globalThis.ordProbe = app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('about:blank');
  const renderer = await win.webContents.executeJavaScript(\`(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return 'no WebGL 2';
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  })()\`);
  const audio = await win.webContents.executeJavaScript(${JSON.stringify(audioClockScript())});
  return { renderer, audio };
});
`;

interface Probe {
  renderer: string;
  audio: AudioClockReading;
}

/** Closes the app, and kills it when it does not close in time (a hung GPU process). */
async function closeOrKill(app: ElectronApplication): Promise<void> {
  const proc = app.process();
  const closed = await settlesWithin(app.close(), 10_000);
  if (closed) return;
  // The app's own children (the GPU process among them) are in its group when it leads one.
  try {
    if (proc.pid !== undefined) process.kill(-proc.pid, 'SIGKILL');
  } catch {
    proc.kill('SIGKILL');
  }
}

/** Starts a throwaway app (with the switches of the tests) and reads what it sees. */
async function probe(): Promise<Probe | null> {
  assertSafeDisplay();
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ord-preflight-'));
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
      args: [...displaySwitches(), ...AUDIO_SWITCHES, '--enable-unsafe-swiftshader', main],
      env: x11Environment({ ...env, ...hostGpuEnvironment() }),
    });
    try {
      const result = app.evaluate(() => (globalThis as { ordProbe?: unknown }).ordProbe);
      let reading: Probe | null = null;
      let failure: unknown;
      const answered = (result as Promise<Probe>).then(
        (value) => {
          reading = value;
        },
        (error: unknown) => {
          failure = error;
        },
      );
      // A hung page gives no reading within the limit.
      await settlesWithin(answered, 30_000);
      if (failure !== undefined) throw failure;
      return reading;
    } finally {
      await closeOrKill(app);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * Vitest global setup of the end-to-end tests. Stops the run when the sound clock is not fit
 * (see {@link audioClockProblem}); the tests follow it, and a wrong clock fails them for reasons
 * that are not in the code. With `ORD_E2E_GPU=1` it also says which renderer the tests will draw
 * with, so that a silent fallback to the software renderer shows (never a failure).
 */
export default async function preflight(): Promise<void> {
  const wantGpu = process.env[GPU_REQUEST] === '1';
  const problem = wantGpu ? gpuProblem(process.platform, process.env) : null;
  if (wantGpu && problem !== null) {
    console.warn(`${GPU_REQUEST}: ${problem}; the tests use the default renderer.`);
  }
  let result: Probe | null;
  try {
    result = await probe();
  } catch (error) {
    throw new Error(`The preflight could not start the app: ${String(error)}`, { cause: error });
  }
  if (result === null) throw new Error('The preflight timed out: the app did not answer in 30 s.');
  if (wantGpu && problem === null) {
    const soft = /swiftshader|llvmpipe|software|warp|basic render/i.test(result.renderer);
    console.info(`${GPU_REQUEST}: WebGL renderer: ${result.renderer}`);
    if (!onHostGpu() || soft) {
      console.warn(
        `${GPU_REQUEST}: the host GPU is not in use; the tests use the default renderer.`,
      );
    }
  }
  const { state, rate } = result.audio;
  console.info(`sound clock: ${rate.toFixed(3)}x real time, AudioContext ${state}`);
  const clockProblem = audioClockProblem(result.audio);
  if (clockProblem !== null) {
    throw new Error(
      `The sound clock is not fit for the tests: ${clockProblem}. Tests that follow the clock ` +
        'would fail for reasons that are not in the code. Fix the machine ' +
        '(audio device or driver) and run again.',
    );
  }
}
