// What every launch of Electron by the end-to-end tests shares: the folders of the repository, the
// Electron executable and the environment the process gets (the app itself, the page harness and
// the preflight probe all start it).
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertSafeDisplay, x11Environment } from '../test-support/e2e-display.ts';

/** The root folder of the repository. */
export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** The folder of the desktop package, which is the app Electron starts. */
export const desktopDir = path.join(repoRoot, 'packages', 'desktop');

/** The path of the Electron executable. */
export function electronExecutable(): string {
  return createRequire(path.join(desktopDir, 'package.json'))('electron') as string;
}

/**
 * The environment of an Electron process: this process's own without `ELECTRON_RUN_AS_NODE` (which
 * would make Electron run as plain Node) and the names in `drop`, with `set` on top, the windows
 * kept in the background on Windows (a real desktop must not lose its focus to a test) and the X
 * display of the run (see `x11Environment`). Fails, before anything is started, when the window
 * would open on the person's own desktop.
 */
export function electronEnvironment(
  set: Record<string, string> = {},
  drop: readonly string[] = [],
): Record<string, string> {
  assertSafeDisplay();
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== 'ELECTRON_RUN_AS_NODE' && !drop.includes(key))
      env[key] = value;
  }
  Object.assign(env, set);
  if (process.platform === 'win32') env.ORD_TEST_BACKGROUND_WINDOWS = '1';
  return x11Environment(env);
}
