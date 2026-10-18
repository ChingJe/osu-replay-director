/**
 * Access to real-world test data (beatmap sets, skins, replays) that cannot be
 * committed to this repository for copyright reasons.
 *
 * The data lives in the folder named by `ORD_LOCAL_DATA`; by default that is a
 * folder called `local` next to the repository (`<repository>/../local`).
 * Suites that need a file are skipped when it is absent, unless
 * `ORD_REQUIRE_LOCAL_DATA=1` is set, in which case they fail instead, so a
 * missing folder can never turn a test run green silently. The one exception
 * is a file registered as optional in `LOCAL_FILES`.
 */
import { appendFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, inject, it } from 'vitest';

declare module 'vitest' {
  export interface ProvidedContext {
    /** The file the workers note skipped real-data suites in (see `global-setup.ts`). */
    ordSkippedSuitesLog: string;
  }
}

/** A real-data suite that was skipped, and the files it was missing. */
interface SkippedSuite {
  readonly name: string;
  readonly missing: string;
}

/** Notes a skipped suite for the list at the end of the run. */
function noteSkipped(suite: SkippedSuite): void {
  // Absent when the run has no global setup that collects them (end-to-end tests).
  const log = inject('ordSkippedSuitesLog') as string | undefined;
  if (log) appendFileSync(log, `${JSON.stringify(suite)}\n`);
}

/** The suites noted in `log`, each once, sorted by name. */
export function readSkippedSuites(log: string): SkippedSuite[] {
  if (!existsSync(log)) return [];
  const byName = new Map<string, SkippedSuite>();
  for (const line of readFileSync(log, 'utf8').split('\n')) {
    if (line.trim() === '') continue;
    const suite = JSON.parse(line) as SkippedSuite;
    byName.set(suite.name, suite);
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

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
function findLocalFile(extension: string, nameIncludes = ''): string | null {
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

/** A real-world file the tests use, found (or not) in the local data folder. */
export interface LocalFile {
  /** The absolute path, or null when the file is not in the folder. */
  readonly path: string | null;
  /** What the file is and how it is found, for skip and failure messages. */
  readonly description: string;
  /**
   * An optional file is a bonus: suites that need it are skipped when it is
   * missing even with `ORD_REQUIRE_LOCAL_DATA=1`.
   */
  readonly optional: boolean;
}

function localFile(
  extension: string,
  nameIncludes: string,
  description: string,
  optional = false,
): LocalFile {
  return { path: findLocalFile(extension, nameIncludes), description, optional };
}

/**
 * Every real-world file the tests use. Suites name the files they need from
 * here, so the file names and the required/optional split live in one place.
 */
export const LOCAL_FILES = {
  /**
   * The beatmap set "Real Artist - Real Map" (beatmapset 0000000),
   * with the difficulties Normal, MapperA's Hard, MapperB's Insane,
   * MapperD's Special, MapperC's DiffC and DiffD.
   */
  realMapOsz: localFile(
    '.osz',
    'local real map',
    'The "Real Artist - Real Map" beatmap set (an .osz whose name contains "local real map")',
  ),
  /** The skin "the local real skin". */
  realSkinOsk: localFile(
    '.osk',
    'the local real skin',
    'The "the local real skin" skin (an .osk whose name contains "the local real skin")',
  ),
  /**
   * The beatmap set "Extra Artist - Extra Map" (beatmapset 0000000), the map the
   * natural cursor style's motion measures were first taken on. Optional.
   */
  realMapExtraOsz: localFile(
    '.osz',
    'second local real map',
    'The "Extra Artist - Extra Map" beatmap set (an .osz whose name contains "second local real map")',
    true,
  ),
  /** Any beatmap set: the first `.osz` in the folder. */
  anyOsz: localFile('.osz', '', 'An .osz file'),
  /** Any skin: the first `.osk` in the folder. */
  anyOsk: localFile('.osk', '', 'An .osk file'),
} as const satisfies Record<string, LocalFile>;

/** The path of a file a running suite needs (its `describeWithLocalData` checked it is there). */
export function localPath(file: LocalFile): string {
  if (file.path === null) throw new Error(`${file.description} not found in ${LOCAL_DIR}`);
  return file.path;
}

/**
 * `describe` for suites that need local data: runs normally when every file
 * in `files` was found, and is skipped otherwise, except that a missing
 * required (not optional) file fails the suite when `ORD_REQUIRE_LOCAL_DATA=1`.
 */
export function describeWithLocalData(
  name: string,
  files: readonly LocalFile[],
  suite: () => void,
): void {
  const missing = files.filter((file) => file.path === null);
  if (missing.length === 0) {
    describe(name, suite);
    return;
  }
  const missingRequired = missing.filter((file) => !file.optional);
  const list = missing.map((file) => file.description).join('; ');
  if (missingRequired.length > 0 && REQUIRE_LOCAL_DATA) {
    describe(name, () => {
      it('has the required local test data', () => {
        const required = missingRequired.map((file) => file.description).join('; ');
        throw new Error(`${required} not found in ${LOCAL_DIR} (ORD_REQUIRE_LOCAL_DATA=1)`);
      });
    });
    return;
  }
  const optional = missingRequired.length === 0 ? ' (optional)' : '';
  console.warn(`Skipping "${name}": ${list} not found in ${LOCAL_DIR}${optional}`);
  noteSkipped({ name, missing: list });
  describe.skip(name, suite);
}
