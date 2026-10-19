// Finds the .NET SDK and runs it for the helper (helpers/ord-helper). Shared by
// build-helper.mjs and test-helper.mjs.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { helperExecutableName, helperRid } from '../packages/server/src/helper/location.ts';
import { root, run } from './lib.mjs';

export const helperDir = path.join(root, 'helpers', 'ord-helper');
export const helperDist = path.join(helperDir, 'dist');
/** Generated test data for the application's tests (the synthetic lazer database). */
export const helperFixtures = path.join(helperDist, 'fixtures');

/** The oldest SDK major version that builds the helper (it targets net10.0). */
const MIN_SDK_MAJOR = 10;

const exe = process.platform === 'win32' ? 'dotnet.exe' : 'dotnet';

/** The places to look for `dotnet`, in order: DOTNET_ROOT, PATH, then the usual install folders. */
export function dotnetCandidates() {
  const list = [];
  if (process.env.DOTNET_ROOT) list.push(path.join(process.env.DOTNET_ROOT, exe));
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    if (dir) list.push(path.join(dir, exe));
  }
  list.push(path.join(os.homedir(), '.dotnet', exe));
  if (process.platform === 'win32') {
    for (const variable of ['ProgramFiles', 'ProgramW6432']) {
      const base = process.env[variable];
      if (base) list.push(path.join(base, 'dotnet', exe));
    }
  } else if (process.platform === 'darwin') {
    list.push('/usr/local/share/dotnet/dotnet', '/opt/homebrew/share/dotnet/dotnet');
  } else {
    list.push('/usr/share/dotnet/dotnet', '/usr/lib/dotnet/dotnet', '/snap/bin/dotnet');
  }
  return list;
}

/** The SDK versions a `dotnet` executable reports, or [] when it has none (only a runtime). */
function sdkVersions(dotnet) {
  const result = spawnSync(dotnet, ['--list-sdks'], { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0 || typeof result.stdout !== 'string') return [];
  return result.stdout
    .split('\n')
    .map((line) => line.trim().split(' ')[0])
    .filter((version) => version);
}

/**
 * The first `dotnet` that has an SDK new enough for the helper, or null.
 * @returns {{ dotnet: string, sdk: string } | null}
 */
export function findDotnet() {
  const seen = new Set();
  for (const candidate of dotnetCandidates()) {
    if (seen.has(candidate) || !existsSync(candidate)) continue;
    seen.add(candidate);
    const sdk = sdkVersions(candidate).find(
      (version) => Number(version.split('.')[0]) >= MIN_SDK_MAJOR,
    );
    if (sdk) return { dotnet: candidate, sdk };
  }
  return null;
}

/** The runtime identifier of the machine this runs on. */
export function hostRid() {
  const rid = helperRid(process.platform, process.arch);
  if (rid === null) throw new Error(`No helper build for ${process.platform}-${process.arch}`);
  return rid;
}

/** The helper's executable in the build for `rid`. */
export function helperExecutable(rid) {
  // Only the Windows builds name the executable differently.
  const platform = rid.startsWith('win-') ? 'win32' : 'linux';
  return path.join(helperDist, rid, helperExecutableName(platform));
}

/**
 * Runs `dotnet` with inherited output. Build servers and node reuse are turned off so that no
 * compiler process outlives the build.
 */
export function runDotnet(dotnet, args, env = {}) {
  return run(dotnet, args, {
    cwd: helperDir,
    env: {
      ...process.env,
      DOTNET_CLI_TELEMETRY_OPTOUT: '1',
      DOTNET_NOLOGO: '1',
      MSBUILDDISABLENODEREUSE: '1',
      DOTNET_CLI_USE_MSBUILD_SERVER: '0',
      UseSharedCompilation: 'false',
      ...env,
    },
    windowsHide: true,
  });
}

/**
 * Publishes a self-contained build of `project` for `rid` into `outDir` (emptied first, so no
 * file of an earlier build stays behind).
 */
export function publish(dotnet, project, rid, outDir) {
  rmSync(outDir, { recursive: true, force: true });
  return runDotnet(dotnet, [
    'publish',
    project,
    '-c',
    'Release',
    '-r',
    rid,
    '--self-contained',
    '-o',
    outDir,
    '--disable-build-servers',
  ]);
}

/** The files a build of the helper depends on, relative to its folder. */
function helperInputs() {
  const files = ['Directory.Build.props', 'Directory.Packages.props', 'global.json'];
  const walk = (relative) => {
    for (const entry of readdirSync(path.join(helperDir, relative), { withFileTypes: true })) {
      const child = path.join(relative, entry.name);
      if (entry.isDirectory()) walk(child);
      else files.push(child);
    }
  };
  walk(path.join('src', 'OrdHelper'));
  return files.sort();
}

/** A hash of the inputs of the helper's build for `rid` with the SDK `sdk`. */
function helperInputHash(rid, sdk) {
  const hash = createHash('sha256').update(`${rid}\n${sdk}\n`);
  for (const file of helperInputs()) {
    hash.update(`${file.split(path.sep).join('/')}\n`);
    hash.update(readFileSync(path.join(helperDir, file)));
  }
  return hash.digest('hex');
}

const STAMP_FILE = '.build-stamp';

/**
 * Publishes the helper for `rid` into `dist/<rid>`, unless the build there was made from the
 * same sources with the same SDK (recorded in `.build-stamp`). Skipping matters beyond speed:
 * republishing empties the folder, which fails on Windows while a helper from it is running.
 * @returns {Promise<number>} the exit code (0 when up to date)
 */
export async function publishHelper(dotnet, rid, sdk) {
  const outDir = path.join(helperDist, rid);
  const stamp = path.join(outDir, STAMP_FILE);
  const inputs = helperInputHash(rid, sdk);
  if (existsSync(helperExecutable(rid)) && existsSync(stamp)) {
    if (readFileSync(stamp, 'utf8').trim() === inputs) {
      console.log(`The helper for ${rid} is up to date`);
      return 0;
    }
  }
  const code = await publish(
    dotnet,
    path.join('src', 'OrdHelper', 'OrdHelper.csproj'),
    rid,
    outDir,
  );
  if (code === 0) writeFileSync(stamp, `${inputs}\n`);
  return code;
}
