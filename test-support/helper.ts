/**
 * Access to the built .NET helper for the tests that need the real one. The build is made by
 * `npm run test:helper` (or `node scripts/build-helper.mjs`), which needs the .NET SDK; it also
 * saves the synthetic lazer database these tests read. `ORD_HELPER_PATH` names another
 * executable.
 *
 * Suites that need the helper are skipped when it has not been built, unless
 * `ORD_REQUIRE_HELPER=1` is set, in which case they fail instead. Suites that also read real
 * data (`describeRealDataWithHelper`) fail as well under `ORD_REQUIRE_LOCAL_DATA=1`, since a run that
 * demands real data must not let them pass by skipping; `ORD_ALLOW_MISSING_HELPER=1` lets them
 * skip anyway (for a machine without the .NET SDK).
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'vitest';
import { HelperClient } from '../packages/server/src/helper/client.ts';
import { helperExecutableName, helperRid } from '../packages/server/src/helper/location.ts';
import { REQUIRE_LOCAL_DATA, noteSkipped } from './local-data.ts';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(REPO_ROOT, 'helpers', 'ord-helper', 'dist');

export const REQUIRE_HELPER = process.env.ORD_REQUIRE_HELPER === '1';
const ALLOW_MISSING_HELPER = process.env.ORD_ALLOW_MISSING_HELPER === '1';

/**
 * Whether a missing helper fails a suite rather than skipping it: always with
 * `ORD_REQUIRE_HELPER=1`, and for real-data suites with `ORD_REQUIRE_LOCAL_DATA=1` unless
 * `ORD_ALLOW_MISSING_HELPER=1`.
 */
function helperRequired(
  realData: boolean,
  env: { requireHelper: boolean; requireLocalData: boolean; allowMissingHelper: boolean },
): boolean {
  if (env.requireHelper) return true;
  return realData && env.requireLocalData && !env.allowMissingHelper;
}

function builtExecutable(): string | null {
  const rid = helperRid(process.platform, process.arch);
  return rid === null ? null : path.join(DIST, rid, helperExecutableName(process.platform));
}

/** The helper's executable (it may not exist). */
const HELPER_EXECUTABLE: string | null = process.env.ORD_HELPER_PATH
  ? path.resolve(process.env.ORD_HELPER_PATH)
  : builtExecutable();

/** A small database shaped like lazer's, saved by the helper's tests (see `FixtureExport.cs`). */
export const SYNTHETIC_REALM = path.join(DIST, 'fixtures', 'synthetic.realm');
/** The same database in an older Realm file format, which the helper upgrades (on its copy). */
export const SYNTHETIC_REALM_FORMAT23 = path.join(DIST, 'fixtures', 'synthetic-format23.realm');

/** The helper executable of a running suite (`describeWithHelper` checked that it exists). */
export function helperExecutable(): string {
  if (HELPER_EXECUTABLE === null) throw new Error('No helper build for this platform');
  return HELPER_EXECUTABLE;
}

/** The running suite's helper, for a test that needs its answers and nothing of how it is run. */
export function openHelper(cacheDir: string): HelperClient {
  return new HelperClient({ executable: helperExecutable(), cacheDir });
}

/**
 * `describe` for suites that need the built helper and the synthetic databases: skipped when
 * either is missing, or failing with `ORD_REQUIRE_HELPER=1`.
 */
export function describeWithHelper(name: string, suite: () => void): void {
  describeNeedingHelper(name, suite, false);
}

/** `describeWithHelper` for a suite that needs only the helper's build, not the databases. */
export function describeWithHelperBuild(name: string, suite: () => void): void {
  describeNeedingHelper(name, suite, false, false);
}

/**
 * `describeWithHelper` for a suite that also reads real data (nested in `describeWithLocalData`):
 * with `ORD_REQUIRE_LOCAL_DATA=1` a missing helper fails it too, unless
 * `ORD_ALLOW_MISSING_HELPER=1`.
 */
export function describeRealDataWithHelper(name: string, suite: () => void): void {
  describeNeedingHelper(name, suite, true);
}

function describeNeedingHelper(
  name: string,
  suite: () => void,
  realData: boolean,
  databases = true,
): void {
  const missing = [
    HELPER_EXECUTABLE !== null && existsSync(HELPER_EXECUTABLE)
      ? null
      : `the helper (${HELPER_EXECUTABLE ?? `no build for ${process.platform}-${process.arch}`})`,
    !databases || (existsSync(SYNTHETIC_REALM) && existsSync(SYNTHETIC_REALM_FORMAT23))
      ? null
      : `the synthetic databases (${path.dirname(SYNTHETIC_REALM)})`,
  ].filter((item) => item !== null);
  if (missing.length === 0) {
    describe(name, suite);
    return;
  }
  const list = missing.join(' and ');
  const env = {
    requireHelper: REQUIRE_HELPER,
    requireLocalData: REQUIRE_LOCAL_DATA,
    allowMissingHelper: ALLOW_MISSING_HELPER,
  };
  if (helperRequired(realData, env)) {
    const flag = REQUIRE_HELPER ? 'ORD_REQUIRE_HELPER=1' : 'ORD_REQUIRE_LOCAL_DATA=1';
    describe(name, () => {
      it('has the built helper', () => {
        throw new Error(
          `${list} not found; run npm run test:helper (${flag}` +
            // Only without ORD_REQUIRE_HELPER=1 can the allowance make a real-data suite skip.
            (realData && !REQUIRE_HELPER
              ? '; ORD_ALLOW_MISSING_HELPER=1 lets this real-data suite skip)'
              : ')'),
        );
      });
    });
    return;
  }
  const allowed = realData && REQUIRE_LOCAL_DATA ? ' (allowed by ORD_ALLOW_MISSING_HELPER=1)' : '';
  console.warn(
    `Skipping "${name}": ${list} not found${allowed}. Run npm run test:helper (needs the .NET ` +
      'SDK) to build it; set ORD_REQUIRE_HELPER=1 to make this a failure.',
  );
  noteSkipped({
    name,
    missing: `${list} (no helper build${allowed}; ORD_REQUIRE_HELPER=1 makes this fail)`,
  });
  // The suite body is not run: it may read the missing files while collecting its tests.
  describe.skip(name, () => {
    it('is skipped', () => {});
  });
}
