// Builds the app and runs the end-to-end tests (e2e/), which drive Electron
// through Playwright. On Linux without a display server the tests run inside
// a virtual X server via `xvfb-run`; set ORD_E2E_XVFB=1 to force that even
// when a display is available.
//
// The tests need the renderer's test hook, so the renderer is built with it
// first; afterwards it and the main process are built again without, so that `dist` is left as a
// normal build, which is checked to contain no trace of the hook.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { desktopDir, root, resolveFrom, run, runNpm, webDir } from './lib.mjs';
import { testHookBuilds } from './test-hooks-marker.mjs';

/**
 * The prefix of the globals the test hooks are exposed as (`__ordTest`, `__ordTestExports`);
 * a normal build must not contain it.
 */
const TEST_HOOK_NAME = '__ordTest';

/** The renderer's pages: the main window's and the hidden render window's. */
const PAGES = ['index.html', 'export.html'];

/** Whether the kernel is WSL's (its version string names Microsoft). */
function isWsl() {
  try {
    return /microsoft/i.test(readFileSync('/proc/version', 'utf8'));
  } catch {
    return false;
  }
}

/** Builds the renderer without the test hook and checks that none of it is left, in every page. */
async function rebuildWithoutHook() {
  const env = { ...process.env };
  delete env.ORD_TEST_HOOKS;
  // The main process is bundled with the same flag (it allows the audio capture's file writes).
  for (const workspace of ['@ord/web', '@ord/desktop']) {
    const code = await runNpm(['run', 'build', '--workspace', workspace], { cwd: root, env });
    if (code !== 0) return code;
  }
  const flagged = testHookBuilds([path.join(webDir, 'dist'), path.join(desktopDir, 'dist')]);
  if (flagged.length > 0) {
    console.error('The normal build is marked as a test-hooks build:', flagged);
    return 1;
  }
  const dist = path.join(webDir, 'dist');
  const leaks = [];
  const files = [];
  for (const entry of await readdir(dist, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.(?:js|html)$/.test(entry.name)) continue;
    const file = path.join(entry.parentPath, entry.name);
    files.push(path.relative(dist, file));
    if ((await readFile(file, 'utf8')).includes(TEST_HOOK_NAME)) leaks.push(file);
  }
  // Every page's scripts are under `dist`, so the scan above covers them all.
  const missing = PAGES.filter((page) => !files.includes(page));
  if (missing.length > 0) {
    console.error('The normal build lacks pages:', missing);
    return 1;
  }
  if (leaks.length > 0) {
    console.error(`The normal build contains the test hook (${TEST_HOOK_NAME}):`, leaks);
    return 1;
  }
  return 0;
}

// The renderer is built with its read-only test hook (`window.__ordTest`),
// which the tests read the state of a playback from.
const buildCode = await runNpm(['run', 'build'], {
  cwd: root,
  env: { ...process.env, ORD_TEST_HOOKS: '1' },
});
if (buildCode !== 0) {
  process.exitCode = buildCode;
} else {
  const vitest = path.join(path.dirname(resolveFrom(root, 'vitest/package.json')), 'vitest.mjs');
  const args = [vitest, 'run', '--config', 'vitest.e2e.config.ts', ...process.argv.slice(2)];
  // One test file at a time, so one app (and one GPU user) at a time. `VITEST_MAX_WORKERS` (set
  // to share the machine in other runs) takes precedence over the config's `fileParallelism:
  // false`, and several apps drawing at once make timing-sensitive tests fail.
  const env = { ...process.env, VITEST_MAX_WORKERS: '1' };

  // Only an X display counts: the app is started on X11 (see test-support/e2e-display.ts), which a
  // Wayland-only desktop does not offer.
  const hasDisplay = Boolean(process.env.DISPLAY);
  // Under WSL the display is the user's own desktop (DISPLAY :0 and a Wayland socket at once), and
  // windows opened there take their focus; the tests always get a virtual X server there, unless
  // ORD_E2E_ALLOW_DISPLAY=1 asks for the real one.
  const onWsl = process.env.WSL_DISTRO_NAME !== undefined || isWsl();
  const wantXvfb =
    process.platform === 'linux' &&
    (!hasDisplay ||
      process.env.ORD_E2E_XVFB === '1' ||
      (onWsl && process.env.ORD_E2E_ALLOW_DISPLAY !== '1'));
  if (wantXvfb && spawnSync('xvfb-run', ['--help'], { stdio: 'ignore', windowsHide: true }).error) {
    console.error(
      'No display is available (or WSL is in use) and xvfb-run is not installed (install the "xvfb" package).',
    );
    process.exitCode = 1;
  } else if (wantXvfb) {
    env.ORD_E2E_XVFB_ACTIVE = '1';
    // Chromium would choose Wayland, and the desktop, over the virtual X server.
    delete env.WAYLAND_DISPLAY;
    if (env.XDG_SESSION_TYPE === 'wayland') delete env.XDG_SESSION_TYPE;
    process.exitCode = await run(
      'xvfb-run',
      ['--auto-servernum', '--server-args=-screen 0 1920x1080x24', process.execPath, ...args],
      { cwd: root, env },
    );
  } else {
    process.exitCode = await run(process.execPath, args, { cwd: root, env });
  }
}
const rebuildCode = await rebuildWithoutHook();
if (rebuildCode !== 0 && !process.exitCode) process.exitCode = rebuildCode;
