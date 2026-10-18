/**
 * Access to real-world test data (beatmap sets, skins, replays) that cannot be
 * committed to this repository for copyright reasons.
 *
 * The data lives in the folder named by `ORD_LOCAL_DATA`; by default that is a
 * folder called `local` next to the repository (`<repository>/../local`).
 * Suites that need a file are skipped when it is absent, unless
 * `ORD_REQUIRE_LOCAL_DATA=1` is set, in which case they fail instead, so a
 * missing folder can never turn a test run green silently.
 */
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'vitest';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const LOCAL_DIR = process.env.ORD_LOCAL_DATA
  ? path.resolve(process.env.ORD_LOCAL_DATA)
  : path.resolve(REPO_ROOT, '..', 'local');

export const REQUIRE_LOCAL_DATA = process.env.ORD_REQUIRE_LOCAL_DATA === '1';

/**
 * The first file (in sorted order) directly inside the local data folder whose
 * name ends with `extension` and contains `nameIncludes` (both
 * case-insensitive), or null when there is none.
 */
export function findLocalFile(extension: string, nameIncludes = ''): string | null {
  if (!existsSync(LOCAL_DIR)) return null;
  const ext = extension.toLowerCase();
  const part = nameIncludes.toLowerCase();
  const found = readdirSync(LOCAL_DIR)
    .sort()
    .find((entry) => {
      const lower = entry.toLowerCase();
      return lower.endsWith(ext) && lower.includes(part);
    });
  return found ? path.join(LOCAL_DIR, found) : null;
}


/**
 * `describe` for suites that need local data: runs normally when every
 * required file was found (`files` contains no null), is skipped otherwise,
 * and fails instead of skipping when `ORD_REQUIRE_LOCAL_DATA=1`.
 *
 * @param files the required files, typically from {@link findLocalFile}
 * @param description what is required, for the skip and failure messages
 */
export function describeWithLocalData(
  name: string,
  files: readonly (string | null)[],
  description: string,
  suite: () => void,
): void {
  if (files.every((file) => file !== null)) {
    describe(name, suite);
  } else if (REQUIRE_LOCAL_DATA) {
    describe(name, () => {
      it('has the required local test data', () => {
        throw new Error(`${description} not found in ${LOCAL_DIR} (ORD_REQUIRE_LOCAL_DATA=1)`);
      });
    });
  } else {
    console.warn(`Skipping "${name}": ${description} not found in ${LOCAL_DIR}`);
    describe.skip(name, suite);
  }
}

// ---------------------------------------------------------------------------
// Files the core tests use
// ---------------------------------------------------------------------------

/**
 * The beatmap set "Real Artist - Real Map" (beatmapset 0000000) as
 * an `.osz`, with the difficulties Normal, MapperA's Hard, MapperB's Insane,
 * MapperD's Special, MapperC's DiffC and DiffD.
 */
export const LOCAL_OSZ_REAL_MAP = findLocalFile('.osz', 'local real map');
export const LOCAL_OSZ_REAL_MAP_DESCRIPTION =
  'The "Real Artist - Real Map" beatmap set (an .osz whose name contains "local real map")';

/** The skin "the local real skin" as an `.osk`. */
export const LOCAL_OSK_REAL_SKIN = findLocalFile('.osk', 'the local real skin');
export const LOCAL_OSK_REAL_SKIN_DESCRIPTION =
  'The "the local real skin" skin (an .osk whose name contains "the local real skin")';
