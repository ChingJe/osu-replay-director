// Builds the app and runs the end-to-end tests (e2e/), which drive Electron
// through Playwright. On Linux without a display server the tests run inside
// a virtual X server via `xvfb-run`; set ORD_E2E_XVFB=1 to force that even
// when a display is available.
//
// The tests need the renderer's test hook, so the renderer is built with it
// first; afterwards it is built again without, so that `dist` is left as a
// normal build, which is checked to contain no trace of the hook.
import { spawnSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { root, resolveFrom, run, runNpm, webDir } from './lib.mjs';

/**
 * The prefix of the globals the test hooks are exposed as (`__ordTest`, `__ordTestExports`);
 * a normal build must not contain it.
 */
const TEST_HOOK_NAME = '__ordTest';

/** The renderer's pages: the main window's and the hidden render window's. */
const PAGES = ['index.html', 'export.html'];

/** Builds the renderer without the test hook and checks that none of it is left, in every page. */
async function rebuildWithoutHook() {
  const env = { ...process.env };
  delete env.ORD_TEST_HOOKS;
  const code = await runNpm(['run', 'build', '--workspace', '@ord/web'], { cwd: root, env });
  if (code !== 0) return code;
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

  const hasDisplay = Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
  const wantXvfb =
    process.platform === 'linux' && (!hasDisplay || process.env.ORD_E2E_XVFB === '1');
  if (wantXvfb && spawnSync('xvfb-run', ['--help'], { stdio: 'ignore' }).error) {
    console.error(
      'No display is available and xvfb-run is not installed (install the "xvfb" package).',
    );
    process.exitCode = 1;
  } else if (wantXvfb) {
    const env = { ...process.env };
    delete env.WAYLAND_DISPLAY;
    process.exitCode = await run(
      'xvfb-run',
      ['--auto-servernum', '--server-args=-screen 0 1920x1080x24', process.execPath, ...args],
      { cwd: root, env },
    );
  } else {
    process.exitCode = await run(process.execPath, args, { cwd: root });
  }
}
const rebuildCode = await rebuildWithoutHook();
if (rebuildCode !== 0 && !process.exitCode) process.exitCode = rebuildCode;
