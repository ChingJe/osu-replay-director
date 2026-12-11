// Helpers shared by the development scripts.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const desktopDir = path.join(root, 'packages', 'desktop');
export const webDir = path.join(root, 'packages', 'web');

/** Path of the Electron executable (downloaded on first use by the `electron` package). */
export function electronExecutable() {
  return /** @type {string} */ (createRequire(path.join(desktopDir, 'package.json'))('electron'));
}

/** Path of a package's file, resolved from the given workspace. */
export function resolveFrom(workspaceDir, specifier) {
  return createRequire(path.join(workspaceDir, 'package.json')).resolve(specifier);
}

/** Path of the Vite CLI. */
export function viteBin() {
  return path.join(path.dirname(resolveFrom(webDir, 'vite/package.json')), 'bin', 'vite.js');
}

/**
 * Runs a command to completion with inherited output. A console program opens no window of its
 * own on Windows; a caller that starts a program with windows of its own (the app) passes
 * `windowsHide: false`, since the option would also hide that program's first window.
 * @returns {Promise<number>} the exit code (1 when killed by a signal)
 */
export function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit', windowsHide: true, ...options });
    child.on('error', reject);
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

/** How to start `npm <args>`: the npm that started this script when possible. */
function npmCommand(args) {
  const npmCli = process.env.npm_execpath;
  if (npmCli?.endsWith('.js')) return { command: process.execPath, args: [npmCli, ...args] };
  const windows = process.platform === 'win32';
  return { command: windows ? 'npm.cmd' : 'npm', args, options: { shell: windows } };
}

/** Starts `npm <args>` with inherited output and returns the child, for a caller that may stop it. */
export function startNpm(args, options = {}) {
  const started = npmCommand(args);
  return spawn(started.command, started.args, {
    stdio: 'inherit',
    windowsHide: true,
    ...started.options,
    ...options,
  });
}

/** Runs `npm <args>` with the npm that started this script when possible. */
export function runNpm(args, options = {}) {
  const started = npmCommand(args);
  return run(started.command, started.args, { ...started.options, ...options });
}

/**
 * Runs `npm <args>` and collects its standard output (its errors go to ours). `timedOut` is true
 * when it was stopped for taking longer than `timeoutMs`, with what it had printed until then.
 * @returns {Promise<{ stdout: string; timedOut: boolean }>}
 */
export function captureNpm(args, { cwd = root, timeoutMs = 0 } = {}) {
  const started = npmCommand(args);
  return new Promise((resolve, reject) => {
    const child = spawn(started.command, started.args, {
      ...started.options,
      cwd,
      stdio: ['ignore', 'pipe', 'inherit'],
      windowsHide: true,
    });
    const chunks = [];
    let timedOut = false;
    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            child.kill();
          }, timeoutMs)
        : null;
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.on('error', (error) => {
      if (timer !== null) clearTimeout(timer);
      reject(error);
    });
    child.on('close', () => {
      if (timer !== null) clearTimeout(timer);
      resolve({ stdout: Buffer.concat(chunks).toString('utf8'), timedOut });
    });
  });
}

/** Environment for launching Electron, without variables that would change its mode. */
export function electronEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  // Set by some tools (e.g. when run from another Electron app); it would make
  // Electron behave like plain Node.
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}
