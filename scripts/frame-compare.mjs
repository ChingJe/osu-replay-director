// Compares the frames of the default projects before and after a change, in one run, so the
// baselines can never be stale: it makes a temporary worktree of the base commit, records the
// frame hashes there (`ORD_FRAME_BASELINE=record`), then compares this checkout against them
// (`ORD_FRAME_BASELINE=compare`) and removes the worktree.
//
//   node scripts/frame-compare.mjs [--base <ref>] [--cases-dir <folder>] [--cases a,b]
//                                  [--work-dir <folder>] [--harness checkout|base] [--keep]
//
// The test code that draws the cases (`e2e/` and `test-support/`) is the checkout's in both runs
// (`--harness checkout`, the default): it is copied over those folders of the base worktree before
// the base is recorded, so that a case or a check this change adds can be recorded on the base,
// and both sides are drawn by the same test code. `--harness base` leaves the base worktree's own.
//
// The cases and the project files they open (`cases.json`, `projects/`) are read from the folder
// the frame suite uses, `<ORD_LOCAL_DATA>/frame-baselines`, or from `--cases-dir` (or
// ORD_FRAME_CASES_DIR). The recorded hashes go to a folder of their own under the work folder, so
// that folder is never changed. `--work-dir` names a folder to make the script's own temporary
// folder in; only that inner folder is removed (with `--keep`, it and the worktree stay). The base is the merge base of `--base` (default `origin/main`) and
// HEAD. The ORD_FRAME_* variables of the suite (`ORD_FRAME_ALLOW`, `ORD_FRAME_SHORTER`…) pass
// through to the compare step. Both runs happen on this machine with the same renderer, so run
// the script the way the e2e tests run (`ORD_E2E_GPU=1 ORD_E2E_XVFB=1 ORD_MUTE_AUDIO=1`, inside
// `xvfb-run -a` on Linux). Exit code: 0 when the compare passes, the failing step's otherwise.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  realpath,
  readdir,
  rm,
  rmdir,
  stat,
  symlink,
  unlink,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { root, startNpm } from './lib.mjs';

export const DEFAULT_BASE = 'origin/main';

/**
 * The options from the command line and the environment.
 * @param {string[]} argv the arguments after the script's name
 * @param {Record<string, string | undefined>} env
 * @returns {{ base: string, casesDir: string, cases: string | null, workDir: string | null, harness: 'checkout' | 'base', keep: boolean }}
 */
export function parseArguments(argv, env = {}) {
  const localData = env.ORD_LOCAL_DATA
    ? path.resolve(env.ORD_LOCAL_DATA)
    : path.resolve(root, '..', 'local');
  const options = {
    base: DEFAULT_BASE,
    casesDir: env.ORD_FRAME_CASES_DIR
      ? path.resolve(env.ORD_FRAME_CASES_DIR)
      : path.join(localData, 'frame-baselines'),
    cases: env.ORD_FRAME_CASES || null,
    workDir: null,
    harness: 'checkout',
    keep: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const argument = argv[i];
    const flag = argument.startsWith('--') ? argument.slice(2) : '';
    const value = argv[i + 1];
    if (flag === 'keep') options.keep = true;
    else if (value === undefined || value.startsWith('--')) {
      throw new Error(`Unknown or incomplete argument: ${argument}`);
    } else if (flag === 'base') options.base = argv[++i];
    else if (flag === 'cases-dir') options.casesDir = path.resolve(argv[++i]);
    else if (flag === 'cases') options.cases = argv[++i];
    else if (flag === 'work-dir') options.workDir = path.resolve(argv[++i]);
    else if (flag === 'harness') {
      const harness = argv[++i];
      if (harness !== 'checkout' && harness !== 'base') {
        throw new Error(`--harness is checkout or base, not ${harness}`);
      }
      options.harness = harness;
    } else throw new Error(`Unknown or incomplete argument: ${argument}`);
  }
  return options;
}

/**
 * Makes `target` show everything of the local data folder `source` except its
 * `frame-baselines` folder: each entry is linked (a junction for a folder, which needs no
 * privilege on Windows; a file that cannot be linked without privilege is copied, which can be
 * slow for a large file).
 */
export async function linkLocalData(source, target) {
  await mkdir(target, { recursive: true });
  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (entry.name === 'frame-baselines') continue;
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    // `stat` follows a link, so a linked folder is linked as a folder too.
    let folder;
    try {
      folder = (await stat(from)).isDirectory();
    } catch {
      console.warn(`Skipped ${from}: a link that points nowhere`);
      continue;
    }
    try {
      await symlink(from, to, folder ? 'junction' : 'file');
    } catch {
      if (folder) throw new Error(`Cannot link ${from}`);
      copyFileSync(from, to);
    }
  }
}

/**
 * Removes a folder made by `linkLocalData` without ever touching what its links point to: each
 * link is removed on its own (never followed), then what is really in the folder.
 */
export async function removeLinkedView(view) {
  let entries;
  try {
    entries = await readdir(view);
  } catch {
    return;
  }
  for (const name of entries) {
    const entry = path.join(view, name);
    if ((await lstat(entry)).isSymbolicLink()) {
      try {
        await unlink(entry);
      } catch {
        await rmdir(entry); // a junction on Windows
      }
    }
  }
  await rm(view, { recursive: true, force: true });
}

/** Whether `inner` is `outer` or lies inside it (compared as written, not through links). */
export function isInside(inner, outer) {
  const relative = path.relative(path.resolve(outer), path.resolve(inner));
  const outside = relative === '..' || relative.startsWith(`..${path.sep}`);
  return !outside && !path.isAbsolute(relative);
}

/** Like `isInside`, through links: both folders must exist. */
export async function isInsideReal(inner, outer) {
  return isInside(await realpath(inner), await realpath(outer));
}

const git = (args, cwd = root) =>
  spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });

/** The commit the change started from: the merge base of `base` and HEAD. */
function baseCommit(base, cwd = root) {
  const found = git(['merge-base', base, 'HEAD'], cwd);
  if (found.status !== 0) {
    throw new Error(`No merge base of ${base} and HEAD: ${found.stderr.trim() || 'git failed'}`);
  }
  return found.stdout.trim();
}

/** The folders of the test code that draws the cases, which the base worktree is given from the checkout. */
export const HARNESS_FOLDERS = ['e2e', 'test-support'];

/**
 * Replaces the test code folders (`HARNESS_FOLDERS`) of the worktree `target` with those of the
 * checkout `source`, so that the base is recorded by the same test code that compares.
 */
export async function copyHarness(source, target) {
  for (const folder of HARNESS_FOLDERS) {
    await rm(path.join(target, folder), { recursive: true, force: true });
    await cp(path.join(source, folder), path.join(target, folder), { recursive: true });
  }
}

/** The npm child that is running, so a signal can stop it by its process id. */
let running = null;

/** Runs `npm <args>` and resolves with its exit code (1 when it was killed by a signal). */
function runNpmTracked(args, options) {
  return new Promise((resolve, reject) => {
    // On Linux the child leads a process group of its own, so a signal can stop all it started.
    const child = startNpm(args, { detached: process.platform !== 'win32', ...options });
    running = child;
    child.on('error', reject);
    child.on('exit', (code) => {
      running = null;
      resolve(code ?? 1);
    });
  });
}

/** Stops the running npm child by its process id and waits (briefly) for it to end. */
async function stopRunning() {
  const child = running;
  if (child === null || child.pid === undefined) return;
  const ended = new Promise((resolve) => child.once('exit', resolve));
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
  } else {
    process.kill(-child.pid, 'SIGTERM'); // the whole group: npm, the tests, Electron
  }
  await Promise.race([ended, new Promise((resolve) => setTimeout(resolve, 10_000))]);
}

/** Runs the frame suite in `cwd` in `mode` against the local data folder `localData`. */
function runSuite(cwd, mode, localData, cases) {
  const env = { ...process.env, ORD_LOCAL_DATA: localData, ORD_FRAME_BASELINE: mode };
  if (cases) env.ORD_FRAME_CASES = cases;
  else delete env.ORD_FRAME_CASES;
  return runNpmTracked(['run', 'test:e2e', '--', 'e2e/default-frames.e2e.ts'], { cwd, env });
}

async function main() {
  const options = parseArguments(process.argv.slice(2), process.env);
  if (!existsSync(path.join(options.casesDir, 'cases.json'))) {
    throw new Error(`${path.join(options.casesDir, 'cases.json')} is missing (--cases-dir).`);
  }
  if (options.workDir !== null) {
    await mkdir(options.workDir, { recursive: true });
    if (
      (await isInsideReal(options.workDir, root)) ||
      (await isInsideReal(options.workDir, options.casesDir))
    ) {
      throw new Error('--work-dir must not be inside the checkout or the cases folder.');
    }
  }
  const localSource = process.env.ORD_LOCAL_DATA
    ? path.resolve(process.env.ORD_LOCAL_DATA)
    : path.resolve(root, '..', 'local');
  const commit = baseCommit(options.base);
  // A folder of this script's own: only it is ever removed, never the folder `--work-dir` names.
  const work = await mkdtemp(path.join(options.workDir ?? os.tmpdir(), 'ord-frame-compare-'));
  const baseTree = path.join(work, 'base');
  const localView = path.join(work, 'local');
  let made = false;
  const removeAll = async () => {
    if (options.keep) {
      console.info(`Kept ${work}`);
      if (made) console.info(`Remove its worktree with: git worktree remove --force ${baseTree}`);
      return;
    }
    let removeFailed = false;
    if (made) {
      const removed = git(['worktree', 'remove', '--force', baseTree]);
      removeFailed = removed.status !== 0;
      if (removeFailed) {
        console.error(`Could not remove the worktree ${baseTree}: ${removed.stderr.trim()}`);
      }
    }
    try {
      await removeLinkedView(localView);
      await rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    } catch (error) {
      console.error(`Could not remove ${work}: ${error.message}`);
      console.error(`Remove it by hand, and run \`git worktree prune\` if the worktree is gone.`);
      return;
    }
    // Only after a failed remove, whose folder is gone now: prune forgets only missing worktrees.
    if (removeFailed) git(['worktree', 'prune']);
    console.info(`Removed ${work}`);
  };
  // One cleanup, shared by the normal end and a signal: each awaits the same promise.
  let cleanup = null;
  const cleanUp = () => {
    cleanup ??= removeAll();
    return cleanup;
  };
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      console.error(`${signal}: stopping and cleaning up ${work}`);
      void stopRunning()
        .then(cleanUp)
        .finally(() => process.exit(130));
    });
  }
  try {
    console.info(`Base commit ${commit} (${options.base}); work folder ${work}`);
    await linkLocalData(localSource, localView);
    const baselines = path.join(localView, 'frame-baselines');
    await mkdir(baselines, { recursive: true });
    await cp(path.join(options.casesDir, 'cases.json'), path.join(baselines, 'cases.json'));
    if (existsSync(path.join(options.casesDir, 'projects'))) {
      await cp(path.join(options.casesDir, 'projects'), path.join(baselines, 'projects'), {
        recursive: true,
      });
    }
    const added = git(['worktree', 'add', '--detach', baseTree, commit]);
    if (added.status !== 0) throw new Error(`git worktree add failed: ${added.stderr.trim()}`);
    made = true;
    // The helper build comes from this checkout: the base and the change share it.
    const helper = path.join(root, 'helpers', 'ord-helper', 'dist');
    if (existsSync(helper)) {
      await cp(helper, path.join(baseTree, 'helpers', 'ord-helper', 'dist'), { recursive: true });
    }
    if (options.harness === 'checkout') await copyHarness(root, baseTree);
    let code = await runNpmTracked(['ci'], { cwd: baseTree });
    if (code !== 0) return code;
    console.info('Recording the base commit...');
    code = await runSuite(baseTree, 'record', localView, options.cases);
    if (code !== 0) return code;
    console.info('Comparing this checkout...');
    return await runSuite(root, 'compare', localView, options.cases);
  } finally {
    await cleanUp();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(error.message);
      process.exit(1);
    },
  );
}
