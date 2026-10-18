// Builds the app and runs the end-to-end tests (e2e/), which drive Electron
// through Playwright. On Linux without a display server the tests run inside
// a virtual X server via `xvfb-run`; set ORD_E2E_XVFB=1 to force that even
// when a display is available.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { root, resolveFrom, run, runNpm } from './lib.mjs';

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
