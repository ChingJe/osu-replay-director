// Builds the app and runs the end-to-end tests (e2e/), which drive Electron
// through Playwright. On Linux without a display server the tests run inside
// a virtual X server via `xvfb-run`; set ORD_E2E_XVFB=1 to force that even
// when a display is available.
//
// The tests need the renderer's test hook, so the renderer is built with it
// first; afterwards it and the main process are built again without, so that `dist` is left as a
// normal build, which is checked to contain no trace of the hook.
//
// One worker, one file at a time, is the default. `ORD_E2E_WORKERS=2` runs the files that may
// share the machine on that many workers, and then the files of `e2e/serial-lane.json` alone; see
// `runWithWorkers`. On Linux each worker has a virtual display of its own; on Windows the windows
// of the tests are shown without the focus and off the screens, so the workers share the desktop.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { desktopDir, root, resolveFrom, run, runNpm, webDir } from './lib.mjs';
import {
  MAX_WORKERS,
  filesOfList,
  gateMarkerPath,
  lanesToRun,
  listArgs,
  reportArgs,
  workersAsked,
} from './e2e-workers.mjs';
import { summaryLines } from './e2e-times.mjs';
import { testHookBuilds } from './test-hooks-marker.mjs';

/**
 * The prefix of the globals the test hooks are exposed as (`__ordTest`, `__ordTestExports`);
 * a normal build must not contain it.
 */
const TEST_HOOK_NAME = '__ordTest';

/** The renderer's pages: the main window's, the hidden render window's and the style preview's. */
const PAGES = ['index.html', 'export.html', 'style-preview.html'];

/** How long a virtual display has to come up, ms. */
const DISPLAY_START_MS = 15_000;

/**
 * The first display number the workers' virtual displays try (above the 99 and up `xvfb-run`
 * takes, so that the two do not look for the same one), and how many numbers beyond one per worker
 * they may try when some are taken.
 */
const FIRST_DISPLAY = 200;
const SPARE_DISPLAYS = 20;

/** The parts of the run that have ended, for the summary (see `summaryLines`). */
const parts = [];

/** Runs `work`, which resolves to an exit code, as the part `name` of the run. */
async function timed(name, work) {
  const began = performance.now();
  const code = await work();
  parts.push({ name, ms: performance.now() - began });
  return code;
}

/** Runs the tests (`start` with the environment given) as the part `name`, with the times of its files. */
async function timedTests(name, workers, env, start) {
  const file = path.join(root, 'out', `e2e-times-${process.pid}.json`);
  rmSync(file, { force: true });
  try {
    const code = await timed(name, () => start({ ...env, ORD_E2E_TIMES_FILE: file }));
    // Not written when the arguments name reporters of their own, or Vitest did not get that far.
    if (existsSync(file)) {
      Object.assign(parts.at(-1), { workers, files: JSON.parse(readFileSync(file, 'utf8')) });
    }
    return code;
  } finally {
    rmSync(file, { force: true });
  }
}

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

/**
 * Starts `count` virtual X servers (one per worker, so that the windows of two apps never share
 * a focus) and resolves to their display names and a function that stops them. A server is told
 * its number (`-displayfd` alone would have it look for a free one among the sockets of
 * `/tmp/.X11-unix`, which WSL does not let it make) and says it through a pipe when it is ready;
 * a number that is taken makes it end, and the next is tried.
 */
async function startDisplays(count) {
  const servers = [];
  const stop = () => {
    for (const server of servers) server.kill('SIGTERM');
  };
  process.once('exit', stop);
  // A stop signal ends this script without its `exit` event: the servers are stopped first.
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      stop();
      process.exit(128 + (signal === 'SIGINT' ? 2 : 15));
    });
  }
  try {
    const displays = [];
    for (let number = FIRST_DISPLAY; displays.length < count; number++) {
      if (number >= FIRST_DISPLAY + count + SPARE_DISPLAYS)
        throw new Error('No free virtual display');
      const server = spawn(
        'Xvfb',
        [
          `:${number}`,
          '-displayfd',
          '3',
          '-screen',
          '0',
          '1920x1080x24',
          '-nolisten',
          'tcp',
          '-noreset',
        ],
        { stdio: ['ignore', 'ignore', 'ignore', 'pipe'], windowsHide: true },
      );
      if (await isReady(server)) {
        servers.push(server);
        displays.push(`:${number}`);
      }
    }
    return { displays, stop };
  } catch (error) {
    stop();
    throw error;
  }
}

/** Whether `server` says it is ready (it writes a line to its fd 3) before it ends or `DISPLAY_START_MS` pass. */
function isReady(server) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      server.kill('SIGTERM');
      resolve(false);
    }, DISPLAY_START_MS);
    const settle = (ready) => {
      clearTimeout(timer);
      resolve(ready);
    };
    server.stdio[3].once('data', () => settle(true));
    server.once('error', () => settle(false));
    server.once('exit', () => settle(false));
  });
}

/**
 * The options that make Vitest write the report of the run's test times (see `reportArgs`);
 * `lane` names the pass of a run with several workers.
 */
function reportOf(lane) {
  return reportArgs(process.argv.slice(2), {
    outputDir: path.join(root, 'out'),
    reportPath: process.env.ORD_E2E_REPORT,
    lane,
  });
}

/** How many test files `lane` has for these arguments (null when Vitest could not say). */
function filesInLane(lane, args, env) {
  const [program, ...rest] = listArgs(args);
  const listed = spawnSync(process.execPath, [program, ...rest], {
    cwd: root,
    env: { ...env, ORD_E2E_LANE: lane },
    encoding: 'utf8',
    windowsHide: true,
  });
  return listed.status === 0 ? filesOfList(listed.stdout).length : null;
}

/**
 * Runs the tests on `workers` workers: first the files that may share the machine, each worker
 * on its own virtual display (Linux) and starting a file only when memory is free
 * (`ORD_E2E_MEM_GATE_GB`, 3.5 GB by default), then the files of the serial lane on one worker. Both passes run whatever the
 * first one's result, so that one run says everything that failed. The exit code is the first
 * that is not 0.
 */
async function runWithWorkers(workers, args, env, virtualDisplays) {
  // Names the files this run leaves for its workers (see the memory gate in test-support).
  const runId = `${process.pid}-${Date.now()}`;
  const { displays, stop } = virtualDisplays
    ? await startDisplays(workers)
    : { displays: [], stop: () => {} };
  try {
    const shared = { ...env, ORD_E2E_WORKERS: String(workers) };
    if (virtualDisplays) {
      shared.ORD_E2E_DISPLAYS = displays.join(',');
      shared.DISPLAY = displays[0];
    }
    const passes = [
      {
        lane: 'parallel',
        env: {
          ...shared,
          VITEST_MAX_WORKERS: String(workers),
          ORD_E2E_MEM_GATE_GB: env.ORD_E2E_MEM_GATE_GB ?? '3.5',
          ORD_E2E_RUN_ID: runId,
        },
      },
      { lane: 'serial', env: { ...shared, VITEST_MAX_WORKERS: '1' } },
    ];
    const counts = passes.map((pass) => filesInLane(pass.lane, args, pass.env));
    let exitCode = 0;
    const toRun = lanesToRun(counts);
    for (const [index, pass] of passes.entries()) {
      if (!toRun.includes(index)) continue;
      console.log(
        `\n[test:e2e] ${pass.lane} lane: ${counts[index] ?? 'some'} file(s), ${pass.env.VITEST_MAX_WORKERS} worker(s)`,
      );
      const code = await timedTests(
        `${pass.lane} lane`,
        Number(pass.env.VITEST_MAX_WORKERS),
        { ...pass.env, ORD_E2E_LANE: pass.lane },
        (passEnv) =>
          run(process.execPath, [...args, ...reportOf(pass.lane)], { cwd: root, env: passEnv }),
      );
      if (exitCode === 0) exitCode = code;
    }
    return exitCode;
  } finally {
    stop();
    rmSync(gateMarkerPath(runId), { force: true });
  }
}

// The renderer is built with its read-only test hook (`window.__ordTest`),
// which the tests read the state of a playback from.
const buildCode = await timed('build', () =>
  runNpm(['run', 'build'], { cwd: root, env: { ...process.env, ORD_TEST_HOOKS: '1' } }),
);
if (buildCode !== 0) {
  process.exitCode = buildCode;
} else {
  const vitest = path.join(path.dirname(resolveFrom(root, 'vitest/package.json')), 'vitest.mjs');
  const args = [vitest, 'run', '--config', 'vitest.e2e.config.ts', ...process.argv.slice(2)];
  // One test file at a time, so one app (and one GPU user) at a time. `VITEST_MAX_WORKERS` (set
  // to share the machine in other runs) takes precedence over the config's `fileParallelism:
  // false`, and several apps drawing at once make timing-sensitive tests fail.
  const env = { ...process.env, VITEST_MAX_WORKERS: '1' };
  // The lane, the displays and the memory gate belong to a run with several workers, which sets them.
  delete env.ORD_E2E_LANE;
  delete env.ORD_E2E_DISPLAYS;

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
  // More than one worker where the apps do not share a focus: on Linux each has a virtual display
  // (Xvfb), on Windows the windows of the tests never take the focus. Nowhere else (the user's own
  // Linux desktop is one display for every window).
  const asked = workersAsked(process.env.ORD_E2E_WORKERS);
  if (asked.capped) console.warn(`ORD_E2E_WORKERS is capped at ${MAX_WORKERS}.`);
  const workers = asked.count > 1 && (wantXvfb || process.platform === 'win32') ? asked.count : 1;
  if (asked.count > 1 && workers === 1) {
    console.warn(
      'ORD_E2E_WORKERS needs Windows, or Linux with a virtual display: running with one worker.',
    );
  }
  env.ORD_E2E_WORKERS = String(workers);
  if (wantXvfb && spawnSync('xvfb-run', ['--help'], { stdio: 'ignore', windowsHide: true }).error) {
    console.error(
      'No display is available (or WSL is in use) and xvfb-run is not installed (install the "xvfb" package).',
    );
    process.exitCode = 1;
  } else {
    if (wantXvfb) {
      env.ORD_E2E_XVFB_ACTIVE = '1';
      // Chromium would choose Wayland, and the desktop, over the virtual X server.
      delete env.WAYLAND_DISPLAY;
      if (env.XDG_SESSION_TYPE === 'wayland') delete env.XDG_SESSION_TYPE;
    }
    // Whatever goes wrong in a run (no virtual display, a program that does not start) must still
    // leave the normal build behind, which the rebuild below does.
    try {
      if (workers > 1) {
        process.exitCode = await runWithWorkers(workers, args, env, wantXvfb);
      } else if (wantXvfb) {
        process.exitCode = await timedTests('tests', 1, env, (testEnv) =>
          run(
            'xvfb-run',
            [
              '--auto-servernum',
              '--server-args=-screen 0 1920x1080x24',
              process.execPath,
              ...args,
              ...reportOf(undefined),
            ],
            { cwd: root, env: testEnv },
          ),
        );
      } else {
        process.exitCode = await timedTests('tests', 1, env, (testEnv) =>
          run(process.execPath, [...args, ...reportOf(undefined)], { cwd: root, env: testEnv }),
        );
      }
    } catch (error) {
      console.error(error);
      process.exitCode = 1;
    }
  }
}
const rebuildCode = await timed('build without the hook', rebuildWithoutHook);
if (rebuildCode !== 0 && !process.exitCode) process.exitCode = rebuildCode;
const fileTimes = JSON.parse(readFileSync(path.join(root, 'e2e', 'file-times.json'), 'utf8'));
console.log(`\n[test:e2e] where the time went\n${summaryLines(parts, fileTimes).join('\n')}`);
