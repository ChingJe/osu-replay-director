// Finds the .NET SDK and runs it for the helper (helpers/ord-helper). Shared by
// build-helper.mjs and test-helper.mjs.
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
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
function candidates() {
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
  for (const candidate of candidates()) {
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

/** Publishes the helper for `rid` into `dist/<rid>`. */
export function publishHelper(dotnet, rid) {
  return publish(
    dotnet,
    path.join('src', 'OrdHelper', 'OrdHelper.csproj'),
    rid,
    path.join(helperDist, rid),
  );
}
