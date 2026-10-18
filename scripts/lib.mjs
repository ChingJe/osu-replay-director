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
 * Runs a command to completion with inherited output.
 * @returns {Promise<number>} the exit code (1 when killed by a signal)
 */
export function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit', ...options });
    child.on('error', reject);
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

/** Runs `npm <args>` with the npm that started this script when possible. */
export function runNpm(args, options = {}) {
  const npmCli = process.env.npm_execpath;
  if (npmCli && npmCli.endsWith('.js')) return run(process.execPath, [npmCli, ...args], options);
  return run(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, {
    shell: process.platform === 'win32',
    ...options,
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
