/**
 * Access to the built .NET helper for the tests that need the real one. The build is made by
 * `npm run test:helper` (or `node scripts/build-helper.mjs`), which needs the .NET SDK; it also
 * saves the synthetic lazer database these tests read. `ORD_HELPER_PATH` names another
 * executable.
 *
 * Suites that need the helper are skipped when it has not been built, unless
 * `ORD_REQUIRE_HELPER=1` is set, in which case they fail instead.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'vitest';
import { helperExecutableName, helperRid } from '../packages/server/src/helper/location.ts';
import { noteSkipped } from './local-data.ts';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(REPO_ROOT, 'helpers', 'ord-helper', 'dist');

export const REQUIRE_HELPER = process.env.ORD_REQUIRE_HELPER === '1';

function builtExecutable(): string | null {
  const rid = helperRid(process.platform, process.arch);
  return rid === null ? null : path.join(DIST, rid, helperExecutableName(process.platform));
}

/** The helper's executable (it may not exist). */
export const HELPER_EXECUTABLE: string | null = process.env.ORD_HELPER_PATH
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

/**
 * `describe` for suites that need the built helper and the synthetic databases: skipped when
 * either is missing, or failing with `ORD_REQUIRE_HELPER=1`.
 */
export function describeWithHelper(name: string, suite: () => void): void {
  const missing = [
    HELPER_EXECUTABLE !== null && existsSync(HELPER_EXECUTABLE)
      ? null
      : `the helper (${HELPER_EXECUTABLE ?? `no build for ${process.platform}-${process.arch}`})`,
    existsSync(SYNTHETIC_REALM) && existsSync(SYNTHETIC_REALM_FORMAT23)
      ? null
      : `the synthetic databases (${path.dirname(SYNTHETIC_REALM)})`,
  ].filter((item) => item !== null);
  if (missing.length === 0) {
    describe(name, suite);
    return;
  }
  const list = missing.join(' and ');
  if (REQUIRE_HELPER) {
    describe(name, () => {
      it('has the built helper', () => {
        throw new Error(`${list} not found; run npm run test:helper (ORD_REQUIRE_HELPER=1)`);
      });
    });
    return;
  }
  console.warn(
    `Skipping "${name}": ${list} not found. Run npm run test:helper (needs the .NET SDK) ` +
      'to build it; set ORD_REQUIRE_HELPER=1 to make this a failure.',
  );
  noteSkipped({ name, missing: `${list} (no helper build; ORD_REQUIRE_HELPER=1 makes this fail)` });
  describe.skip(name, suite);
}
