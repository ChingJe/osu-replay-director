// Development mode: runs the Vite dev server for the renderer, rebuilds the
// main process and preload on change (restarting Electron), and opens the app
// against the dev server. Closing the window or pressing Ctrl+C stops everything.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { desktopDir, electronEnv, electronExecutable, root, run, viteBin, webDir } from './lib.mjs';

const port = Number(process.env.ORD_WEB_PORT) || 5173;
const devServerUrl = `http://127.0.0.1:${port}/`;
/** Extra arguments for Electron, e.g. `npm run dev -- --inspect=9229`. */
const electronArgs = process.argv.slice(2);

const pictures = await run(process.execPath, [
  path.join(root, 'packages', 'builtin-skin', 'src', 'build-styles.ts'),
]);
if (pictures !== 0) process.exit(pictures);

const { buildDesktop } = await import(pathToFileURL(path.join(desktopDir, 'build.mjs')).href);

/** @type {import('node:child_process').ChildProcess | null} */
let electron = null;
let restarting = false;
let stopping = false;
/** @type {NodeJS.Timeout | undefined} */
let restartTimer;

const vite = spawn(process.execPath, [viteBin()], {
  cwd: webDir,
  stdio: 'inherit',
  env: { ...process.env, ORD_WEB_PORT: String(port) },
  windowsHide: true,
});
vite.on('exit', (code) => stop(code ?? 0));

const stopWatching = await buildDesktop({
  watch: true,
  // Main and preload rebuild separately; coalesce them into one restart.
  onRebuild: () => {
    clearTimeout(restartTimer);
    restartTimer = setTimeout(() => {
      if (!electron || stopping) return;
      console.log('[dev] main process changed, restarting Electron');
      restarting = true;
      electron.kill();
    }, 200);
  },
});

async function waitForDevServer() {
  for (let attempt = 0; attempt < 300; attempt++) {
    if (stopping) return false;
    try {
      const response = await fetch(devServerUrl);
      if (response.ok) return true;
    } catch {
      // Not up yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`The Vite dev server did not start at ${devServerUrl}`);
}

function startElectron() {
  electron = spawn(electronExecutable(), [...electronArgs, desktopDir], {
    stdio: 'inherit',
    env: electronEnv({ ORD_DEV_SERVER_URL: devServerUrl }),
    // The app's own window must show: windowsHide would hide the first window the app opens.
    windowsHide: false,
  });
  electron.on('exit', (code) => {
    electron = null;
    if (restarting && !stopping) {
      restarting = false;
      startElectron();
    } else {
      stop(code ?? 0);
    }
  });
}

function stop(exitCode) {
  if (stopping) return;
  stopping = true;
  clearTimeout(restartTimer);
  process.exitCode = exitCode;
  electron?.kill();
  vite.kill();
  void stopWatching();
}

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

if (await waitForDevServer()) startElectron();
