/**
 * The `.ordproject` file: a zip archive that takes one studio project to another computer. It
 * holds `project.json` (the project, the facts the project list shows, and the list of what else
 * is in the file) and, each only when the project has or the user asked for it:
 *
 * - `assets/<sha256>.<ext>`: the files of the asset folder the project names, packed by the
 *   rules of a layout preset's files (`planPacking`: one file at most 300 MB, all of them
 *   1 GB); a file beyond them is only named, and shows as missing where the project is imported;
 * - `replay.osr`: the replay the project was made for (a project made for Auto has none);
 * - `beatmapset.osz`: the whole beatmap set, only when the user chose to include it.
 *
 * The beatmap is otherwise looked for by its MD5 where the project is imported. This module
 * holds the rules every reader and writer applies (names, sizes, what must be there); reading
 * and writing the zip itself is the main process's (see the server's `projects/archive.ts`).
 */

import type { ProjectMeta } from './api-projects.ts';
import { MAX_PROJECT_BYTES, MAX_PROJECT_TEXT, isProjectKey } from './api-projects.ts';
import { ASSET_TYPES, MAX_ASSETS, SHA256_HEX } from './asset-refs.ts';
import { MAX_COMPRESSION_RATIO, assetEntryName, shownName } from './layout-preset/archive.ts';
import type { ArchiveEntry } from './layout-preset/archive.ts';
import { LAYOUT_PRESET_LIMITS } from './layout-preset/layout-preset.ts';
import type { LayoutPresetAsset } from './layout-preset/layout-preset.ts';
import {
  boolean,
  firstProblem,
  integer,
  list,
  object,
  oneOf,
  pattern,
  text,
} from './field-checks.ts';
import { isMd5Hex } from './api-library.ts';

export const PROJECT_FILE_EXTENSION = '.ordproject';

/** What every project archive's `format` says. */
export const PROJECT_ARCHIVE_FORMAT = 'osu-replay-director/project-archive';
/** Only this version of the format is read. */
export const PROJECT_ARCHIVE_VERSION = 1;

export const PROJECT_JSON_NAME = 'project.json';
export const PROJECT_REPLAY_NAME = 'replay.osr';
export const PROJECT_BEATMAP_SET_NAME = 'beatmapset.osz';

/** The limits of a project archive; data beyond them is refused, never cut. */
export const PROJECT_ARCHIVE_LIMITS = Object.freeze({
  /** `project.json`: the project and the facts around it, bytes. */
  jsonBytes: MAX_PROJECT_BYTES + 1024 * 1024,
  /** The replay file, bytes (what the library takes of a replay). */
  replayBytes: 32 * 1024 * 1024,
  /** The beatmap set's archive, bytes (what the library takes of an archive). */
  beatmapSetBytes: 1024 * 1024 * 1024,
  /** One packed asset, and all of them, bytes (those of a layout preset). */
  assetBytes: LAYOUT_PRESET_LIMITS.assetBytes,
  assetsTotalBytes: LAYOUT_PRESET_LIMITS.totalBytes,
});

/** A file of the project archive that is not an asset. */
export interface ArchivedFile {
  /** Its size, bytes. */
  bytes: number;
  /** Its SHA-256, lower-case hex. */
  sha256: string;
}

/** What `project.json` of a project archive holds. */
export interface ProjectArchive {
  format: typeof PROJECT_ARCHIVE_FORMAT;
  version: typeof PROJECT_ARCHIVE_VERSION;
  /** When it was made, as an ISO 8601 UTC time; only shown. */
  createdAt: string;
  /** The version of the application that made it; only shown. */
  appVersion: string;
  /** The project's key (it says what the project was made for). */
  key: string;
  meta: ProjectMeta;
  /** The project as the page saved it (plain data, checked by the page when it is opened). */
  project: unknown;
  /** The files of the asset folder the project names that the main process had; each once. */
  assets: LayoutPresetAsset[];
  /** The replay file in the archive (`replay.osr`); null when it has none. */
  replay: ArchivedFile | null;
  /** The beatmap set's archive in the archive (`beatmapset.osz`); null when it has none. */
  beatmapSet: ArchivedFile | null;
}

/** The name of a packed asset: `assetEntryName`'s form (the extension of one of the kinds). */
const ASSET_ENTRY = /^assets\/[0-9a-f]{64}\.[a-z0-9]{3,4}$/;

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

/**
 * What is wrong with an archive's directory, before anything is unpacked: an entry that is not
 * a plain file, a name other than `project.json`, `replay.osr`, `beatmapset.osz` and
 * `assets/<sha256>.<ext>` (so no folders, absolute paths, `..`, backslashes or other files), a
 * name listed twice, more entries than a project can need, a file larger than its limit, or an
 * entry that compresses more than {@link MAX_COMPRESSION_RATIO} (but `project.json`, which is
 * text and may repeat itself a lot). Null when none is. Sizes are claimed by the archive; the
 * reader counts the bytes it unpacks and stops at the same limits.
 */
export function projectArchiveProblem(entries: readonly ArchiveEntry[]): string | null {
  if (entries.length > 3 + MAX_ASSETS) return `the file has more than ${3 + MAX_ASSETS} entries`;
  const names = new Set<string>();
  let assets = 0;
  for (const entry of entries) {
    if (entry.kind !== 'file') return `${shownName(entry.name)} is not a plain file`;
    if (names.has(entry.name)) return `${shownName(entry.name)} is listed twice`;
    names.add(entry.name);
    let limit: number;
    if (entry.name === PROJECT_JSON_NAME) limit = PROJECT_ARCHIVE_LIMITS.jsonBytes;
    else if (entry.name === PROJECT_REPLAY_NAME) limit = PROJECT_ARCHIVE_LIMITS.replayBytes;
    else if (entry.name === PROJECT_BEATMAP_SET_NAME)
      limit = PROJECT_ARCHIVE_LIMITS.beatmapSetBytes;
    else if (ASSET_ENTRY.test(entry.name)) {
      limit = PROJECT_ARCHIVE_LIMITS.assetBytes;
      assets += entry.size;
    } else return `${shownName(entry.name)} has no place in a project`;
    if (!Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > limit) {
      return `${shownName(entry.name)} is larger than ${limit} bytes`;
    }
    if (!Number.isSafeInteger(entry.packedSize) || entry.packedSize < 0) {
      return `${shownName(entry.name)} has no packed size`;
    }
    if (
      entry.name !== PROJECT_JSON_NAME &&
      entry.size > MAX_COMPRESSION_RATIO * Math.max(1, entry.packedSize)
    ) {
      return `${shownName(entry.name)} unpacks to more than ${MAX_COMPRESSION_RATIO} times its size`;
    }
  }
  if (assets > PROJECT_ARCHIVE_LIMITS.assetsTotalBytes)
    return 'its files are larger than they may be';
  if (!names.has(PROJECT_JSON_NAME)) return `the file has no ${PROJECT_JSON_NAME}`;
  return null;
}

function checkArchivedFile(value: unknown, path: string, maxBytes: number): ArchivedFile | null {
  if (value === null) return null;
  const fields = object(value, path, ['bytes', 'sha256']);
  return {
    bytes: integer(fields.bytes, `${path}.bytes`, 1, maxBytes),
    sha256: pattern(fields.sha256, `${path}.sha256`, SHA256_HEX, 'a SHA-256 in lower-case hex'),
  };
}

function checkAssets(value: unknown, path: string): LayoutPresetAsset[] {
  const listed = new Set<string>();
  let packedBytes = 0;
  return list(value, path, MAX_ASSETS).map((asset, index) => {
    const at = `${path}[${index}]`;
    const fields = object(asset, at, ['sha256', 'type', 'name', 'bytes', 'packed']);
    const sha256 = pattern(
      fields.sha256,
      `${at}.sha256`,
      SHA256_HEX,
      'a SHA-256 in lower-case hex',
    );
    if (listed.has(sha256)) throw new Error(`${at}.sha256 must be a file not listed before`);
    listed.add(sha256);
    const packed = boolean(fields.packed, `${at}.packed`);
    // A file only named may be any size: it is not in the archive.
    const bytes = integer(
      fields.bytes,
      `${at}.bytes`,
      1,
      packed ? PROJECT_ARCHIVE_LIMITS.assetBytes : Number.MAX_SAFE_INTEGER,
    );
    if (packed) packedBytes += bytes;
    if (packedBytes > PROJECT_ARCHIVE_LIMITS.assetsTotalBytes) {
      throw new Error(
        `${path} must be files of at most ${PROJECT_ARCHIVE_LIMITS.assetsTotalBytes} bytes in all`,
      );
    }
    return {
      sha256,
      type: oneOf(fields.type, `${at}.type`, ASSET_TYPES),
      name: text(fields.name, `${at}.name`, 255),
      bytes,
      packed,
    };
  });
}

/**
 * The strict check of the `project.json` of a project archive (parsed JSON from outside):
 * exactly the fields of {@link ProjectArchive}, every text and list within its limit. The
 * project itself is plain data the page checks when it opens it. Returns the problem (the first
 * wrong field, by its path) or the checked archive.
 */
export function checkProjectArchive(value: unknown): ProjectArchive | { problem: string } {
  let checked: ProjectArchive | null = null;
  const problem = firstProblem(() => {
    const fields = object(value, 'project', [
      'format',
      'version',
      'createdAt',
      'appVersion',
      'key',
      'meta',
      'project',
      'assets',
      'replay',
      'beatmapSet',
    ]);
    if (fields.format !== PROJECT_ARCHIVE_FORMAT) {
      throw new Error('format must be the one of a project file');
    }
    if (fields.version !== PROJECT_ARCHIVE_VERSION) {
      throw new Error(`version must be ${PROJECT_ARCHIVE_VERSION}`);
    }
    if (!isProjectKey(fields.key)) throw new Error('key must be a project key');
    const meta = object(fields.meta, 'meta', ['title', 'subtitle', 'beatmapMd5']);
    const beatmapMd5 = meta.beatmapMd5;
    if (beatmapMd5 !== null && !isMd5Hex(beatmapMd5)) {
      throw new Error('meta.beatmapMd5 must be an MD5 in lower-case hex, or null');
    }
    const replay = checkArchivedFile(fields.replay, 'replay', PROJECT_ARCHIVE_LIMITS.replayBytes);
    if (replay !== null && !fields.key.startsWith('replay:')) {
      throw new Error('replay must be absent from the project of Auto');
    }
    checked = {
      format: PROJECT_ARCHIVE_FORMAT,
      version: PROJECT_ARCHIVE_VERSION,
      createdAt: pattern(fields.createdAt, 'createdAt', ISO_TIME, 'an ISO 8601 UTC time'),
      appVersion: pattern(fields.appVersion, 'appVersion', /^[0-9A-Za-z.+-]{1,32}$/, 'a version'),
      key: fields.key,
      meta: {
        title: text(meta.title, 'meta.title', MAX_PROJECT_TEXT, 0),
        subtitle: text(meta.subtitle, 'meta.subtitle', MAX_PROJECT_TEXT, 0),
        beatmapMd5,
      },
      project: fields.project,
      assets: checkAssets(fields.assets, 'assets'),
      replay,
      beatmapSet: checkArchivedFile(
        fields.beatmapSet,
        'beatmapSet',
        PROJECT_ARCHIVE_LIMITS.beatmapSetBytes,
      ),
    };
  });
  return problem === null && checked !== null ? checked : { problem: problem ?? 'unreadable' };
}

/**
 * What is wrong between a checked archive and its files: a file `assets` lists as packed that
 * the archive does not have (or of another size), the replay or beatmap set it describes and
 * the archive lacks, or a file the archive has that `project.json` does not list. Null when they
 * match.
 */
export function projectArchiveFilesProblem(
  archive: Pick<ProjectArchive, 'assets' | 'replay' | 'beatmapSet'>,
  entries: readonly ArchiveEntry[],
): string | null {
  const files = new Map(
    entries.filter((entry) => entry.name !== PROJECT_JSON_NAME).map((entry) => [entry.name, entry]),
  );
  const take = (name: string, bytes: number, what: string): string | null => {
    const entry = files.get(name);
    if (entry === undefined) return `${what} is missing`;
    if (entry.size !== bytes) return `${what} is not the size listed`;
    files.delete(name);
    return null;
  };
  for (const asset of archive.assets.filter((listed) => listed.packed)) {
    const problem = take(assetEntryName(asset), asset.bytes, `the file ${shownName(asset.name)}`);
    if (problem !== null) return problem;
  }
  if (archive.replay !== null) {
    const problem = take(PROJECT_REPLAY_NAME, archive.replay.bytes, 'the replay');
    if (problem !== null) return problem;
  }
  if (archive.beatmapSet !== null) {
    const problem = take(PROJECT_BEATMAP_SET_NAME, archive.beatmapSet.bytes, 'the beatmap set');
    if (problem !== null) return problem;
  }
  const [extra] = files.keys();
  return extra === undefined ? null : `${shownName(extra)} is not a file the project lists`;
}
