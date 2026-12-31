/**
 * The `.ordproject` file: a zip archive that takes one studio project to another computer. It
 * holds `project.json` (the project, the facts the project list shows, and the list of what else
 * is in the file) and, each only when the project has or the user asked for it:
 * - `assets/<sha256>.<ext>`: the named files of the asset folder, packed as a layout preset's
 *   (`planPacking`); a file beyond those limits is only named, and shows as missing on import;
 * - `website/<sha256>.<ext>`: the pictures of the website data in the project, when chosen;
 * - `replay.osr` (none for Auto), or each chosen replay of two plays as `replays/<hash>.osr`;
 * - `beatmapset.osz` (the whole beatmap set, only when the user chose to include it).
 *
 * The beatmap is otherwise looked for by its MD5. Here are the rules every reader and writer
 * applies; the zip itself is read and written by the server's `projects/archive.ts`.
 */

import type { ProjectMeta } from '../api-projects.ts';
import { MAX_PROJECT_BYTES } from '../api-projects.ts';
import { checkProjectMeta } from './meta.ts';
import { playsOfProject, samePlays } from './plays.ts';
import { OTHER_PLAYS } from '../edit/edit-timeline.ts';
import { ASSET_KEY, ASSET_TYPES, MAX_ASSETS, SHA256_HEX, isLinkKey } from '../asset-refs.ts';
import { entryProblem, shownName } from '../archive-entries.ts';
import type { ArchiveEntry } from '../archive-entries.ts';
import { assetEntryName } from '../layout-presets/archive.ts';
import { LAYOUT_PRESET_LIMITS } from '../layout-presets/layout-preset.ts';
import type { LayoutPresetAsset } from '../layout-presets/layout-preset.ts';
import { MAX_KEPT_PICTURES } from '../export/kept-website.ts';
import { IMAGE_TYPES } from '../images/image-info.ts';
import type { ImageType } from '../images/image-info.ts';
import { websitePictureMaxBytes } from '../osu-api/picture-url.ts';
import {
  boolean,
  fail,
  firstProblem,
  integer,
  isPlainObject,
  list,
  object,
  oneOf,
  pattern,
  text,
} from '../field-checks.ts';

export const PROJECT_FILE_EXTENSION = '.ordproject';

/** What every project archive's `format` says. */
export const PROJECT_ARCHIVE_FORMAT = 'osu-replay-director/project-archive';
/**
 * The version of the format, which is the version of the project inside (`StoredProject.version`).
 * Version 1, of 0.1.0 to 0.2.2, is read too.
 */
export const PROJECT_ARCHIVE_VERSION = 2;
/** The version of the file of a project with two plays, and of no other. */
export const PROJECT_ARCHIVE_PAIR_VERSION = 3;

export const PROJECT_JSON_NAME = 'project.json';
const PROJECT_REPLAY_NAME = 'replay.osr';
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
  /** One website picture, and all of them, bytes. */
  websitePictureBytes: websitePictureMaxBytes('cover'),
  websiteBytes: 300 * 1024 * 1024,
  /** The sizes in pixels of all the website pictures, added up: what checking them costs. */
  websitePixels: 400_000_000,
});

/** The profile pictures and the other pictures of one project's website data. */
const MAX_WEBSITE_PICTURES = 2 * MAX_KEPT_PICTURES;

/** The most entries a project file has: `project.json`, the replays, the beatmap set and the files. */
export const PROJECT_ARCHIVE_ENTRIES = 3 + OTHER_PLAYS.length + MAX_ASSETS + MAX_WEBSITE_PICTURES;

/** A website picture the archive carries. */
export interface ArchivedPicture {
  sha256: string;
  type: ImageType;
  bytes: number;
}

/** The name a website picture has in the archive. */
export function websiteEntryName(picture: Pick<ArchivedPicture, 'sha256' | 'type'>): string {
  return `website/${assetEntryName(picture).slice('assets/'.length)}`;
}

/** A file of the project archive that is not an asset. */
export interface ArchivedFile {
  /** Its size, bytes. */
  bytes: number;
  /** Its SHA-256, lower-case hex. */
  sha256: string;
}

/** The replay files a project archive lists: of one play, or of a project of two. */
export type ArchivedReplayList =
  | {
      version: 1 | typeof PROJECT_ARCHIVE_VERSION;
      /** The replay file in the archive (`replay.osr`); null when it has none. */
      replay: ArchivedFile | null;
    }
  | {
      version: typeof PROJECT_ARCHIVE_PAIR_VERSION;
      /** The replay files in the archive (`replays/<hash>.osr`), of those of the two it has. */
      replays: ArchivedFile[];
    };

/** What `project.json` of a project archive holds. */
export type ProjectArchive = ProjectArchiveContents & ArchivedReplayList;

interface ProjectArchiveContents {
  format: typeof PROJECT_ARCHIVE_FORMAT;
  /** When it was made, as an ISO 8601 UTC time; only shown. */
  createdAt: string;
  /** The version of the application that made it; only shown. */
  appVersion: string;
  /** The project's name, the play it was made for and what the project list shows of it. */
  meta: ProjectMeta;
  /** The project as the page saved it (plain data, checked by the page when it is opened). */
  project: unknown;
  /** The files of the asset folder the project names that the main process had; each once. */
  assets: LayoutPresetAsset[];
  /** The beatmap set's archive in the archive (`beatmapset.osz`); null when it has none. */
  beatmapSet: ArchivedFile | null;
  /** The website pictures in the archive; absent when it has none. */
  website?: ArchivedPicture[];
}

/** The hash a replay play names a file of this SHA-256 by. */
export function replayHashOf(sha256: string): string {
  return sha256.slice(0, 32);
}

type ReplayFiles = { replay: ArchivedFile | null } | { replays: ArchivedFile[] };

/** The replay files `archive` lists, each with the name it has in the archive. */
export function archivedReplays(archive: ReplayFiles): { entry: string; file: ArchivedFile }[] {
  if ('replays' in archive) {
    return archive.replays.map((file) => ({
      entry: `replays/${replayHashOf(file.sha256)}.osr`,
      file,
    }));
  }
  return archive.replay === null ? [] : [{ entry: PROJECT_REPLAY_NAME, file: archive.replay }];
}

const PAIR_REPLAY_ENTRY = /^replays\/[0-9a-f]{32}\.osr$/;
/** The name of a packed asset: `assetEntryName`'s form (the extension of one of the kinds). */
const ASSET_ENTRY = /^assets\/[0-9a-f]{64}\.[a-z0-9]{3,4}$/;
const WEBSITE_ENTRY = /^website\/[0-9a-f]{64}\.[a-z0-9]{3,4}$/;

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

/** The most unpacked bytes of the entry named, or null when a project has no place for it. */
function projectEntryLimit(name: string): number | null {
  if (name === PROJECT_JSON_NAME) return PROJECT_ARCHIVE_LIMITS.jsonBytes;
  if (name === PROJECT_REPLAY_NAME || PAIR_REPLAY_ENTRY.test(name)) {
    return PROJECT_ARCHIVE_LIMITS.replayBytes;
  }
  if (name === PROJECT_BEATMAP_SET_NAME) return PROJECT_ARCHIVE_LIMITS.beatmapSetBytes;
  if (WEBSITE_ENTRY.test(name)) return PROJECT_ARCHIVE_LIMITS.websitePictureBytes;
  return ASSET_ENTRY.test(name) ? PROJECT_ARCHIVE_LIMITS.assetBytes : null;
}

/**
 * What is wrong with an archive's directory, before anything is unpacked: an entry that is not
 * a plain file or has a name with no place in a project (so no folders, absolute paths, `..` or
 * backslashes), a name listed twice, more entries than a project can need, a file larger than
 * its limit, or one that compresses more than 100 times its packed size (but `project.json`,
 * which is text and may repeat itself a lot). Null when none is. Sizes are claimed by the
 * archive; the reader counts the bytes it unpacks and stops at the same limits.
 */
export function projectArchiveProblem(entries: readonly ArchiveEntry[]): string | null {
  if (entries.length > PROJECT_ARCHIVE_ENTRIES) {
    return `the file has more than ${PROJECT_ARCHIVE_ENTRIES} entries`;
  }
  const names = new Set<string>();
  let assets = 0;
  let website = 0;
  for (const entry of entries) {
    const problem = entryProblem(entry, names, {
      limitOf: projectEntryLimit,
      place: 'a project',
      // project.json is text and may repeat itself a lot.
      exemptFromRatio: entry.name === PROJECT_JSON_NAME,
    });
    if (problem !== null) return problem;
    if (ASSET_ENTRY.test(entry.name)) assets += entry.size;
    if (WEBSITE_ENTRY.test(entry.name)) website += entry.size;
  }
  if (assets > PROJECT_ARCHIVE_LIMITS.assetsTotalBytes)
    return 'its files are larger than they may be';
  if (website > PROJECT_ARCHIVE_LIMITS.websiteBytes)
    return 'its website pictures are larger than they may be';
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
    const sha256 = pattern(fields.sha256, `${at}.sha256`, ASSET_KEY, 'a SHA-256 or link key');
    if (listed.has(sha256)) fail(`${at}.sha256`, 'a file not listed before');
    listed.add(sha256);
    const packed = boolean(fields.packed, `${at}.packed`);
    // A linked file is only a name here: there is nothing of it to pack.
    if (packed && isLinkKey(sha256)) fail(`${at}.packed`, 'false for a linked file');
    // A file only named may be any size: it is not in the archive.
    const bytes = integer(
      fields.bytes,
      `${at}.bytes`,
      1,
      packed ? PROJECT_ARCHIVE_LIMITS.assetBytes : Number.MAX_SAFE_INTEGER,
    );
    if (packed) packedBytes += bytes;
    if (packedBytes > PROJECT_ARCHIVE_LIMITS.assetsTotalBytes) {
      fail(path, `files of at most ${PROJECT_ARCHIVE_LIMITS.assetsTotalBytes} bytes in all`);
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

function checkWebsite(value: unknown, path: string): ArchivedPicture[] {
  const listed = new Set<string>();
  let total = 0;
  return list(value, path, MAX_WEBSITE_PICTURES).map((picture, index) => {
    const at = `${path}[${index}]`;
    const fields = object(picture, at, ['sha256', 'type', 'bytes']);
    const sha256 = pattern(
      fields.sha256,
      `${at}.sha256`,
      SHA256_HEX,
      'a SHA-256 in lower-case hex',
    );
    if (listed.has(sha256)) fail(`${at}.sha256`, 'a picture not listed before');
    listed.add(sha256);
    const { websitePictureBytes, websiteBytes } = PROJECT_ARCHIVE_LIMITS;
    const bytes = integer(fields.bytes, `${at}.bytes`, 1, websitePictureBytes);
    total += bytes;
    if (total > websiteBytes) fail(path, `pictures of at most ${websiteBytes} bytes in all`);
    return { sha256, type: oneOf(fields.type, `${at}.type`, IMAGE_TYPES), bytes };
  });
}

/** The replays of a project of two: each the file of one of its `plays`, none listed twice. */
function checkReplays(value: unknown, path: string, plays: readonly string[]): ArchivedFile[] {
  const listed = new Set<string>();
  return list(value, path, plays.length).map((replay, index) => {
    const at = `${path}[${index}]`;
    const file = checkArchivedFile(replay, at, PROJECT_ARCHIVE_LIMITS.replayBytes);
    if (file === null) fail(at, 'a replay file');
    const hash = replayHashOf(file.sha256);
    if (!plays.includes(hash)) fail(`${at}.sha256`, 'that of a replay of the project');
    if (listed.has(hash)) fail(at, 'a replay not listed before');
    listed.add(hash);
    return file;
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
    const pair = isPlainObject(value) && value.version === PROJECT_ARCHIVE_PAIR_VERSION;
    const fields = object(
      value,
      'project',
      [
        'format',
        'version',
        'createdAt',
        'appVersion',
        'meta',
        'project',
        'assets',
        pair ? 'replays' : 'replay',
        'beatmapSet',
      ],
      ['website'],
    );
    if (fields.format !== PROJECT_ARCHIVE_FORMAT) {
      fail('format', 'the one of a project file');
    }
    const { version } = fields;
    if (version !== 1 && version !== PROJECT_ARCHIVE_VERSION && !pair) {
      fail('version', `1, ${PROJECT_ARCHIVE_VERSION} or ${PROJECT_ARCHIVE_PAIR_VERSION}`);
    }
    const meta = checkProjectMeta(fields.meta);
    if ('problem' in meta) fail('meta', `a project's meta (${meta.problem})`);
    let replays: ArchivedReplayList;
    if (pair) {
      const hashes = meta.plays.flatMap((play) => (play.kind === 'replay' ? [play.hash] : []));
      replays = {
        version: PROJECT_ARCHIVE_PAIR_VERSION,
        replays: checkReplays(fields.replays, 'replays', hashes),
      };
    } else {
      const replay = checkArchivedFile(fields.replay, 'replay', PROJECT_ARCHIVE_LIMITS.replayBytes);
      if (replay !== null && meta.plays.some((play) => play.kind !== 'replay')) {
        fail('replay', 'absent from the project of Auto');
      }
      replays = { version: version as 1 | typeof PROJECT_ARCHIVE_VERSION, replay };
    }
    const plays = playsOfProject(meta.plays[0]!, fields.project);
    if ('problem' in plays || !samePlays(plays, meta.plays) || plays.length > 1 !== pair) {
      fail('project', pair ? 'one with the two plays the file names' : 'one with a single play');
    }
    checked = {
      format: PROJECT_ARCHIVE_FORMAT,
      ...replays,
      createdAt: pattern(fields.createdAt, 'createdAt', ISO_TIME, 'an ISO 8601 UTC time'),
      appVersion: pattern(fields.appVersion, 'appVersion', /^[0-9A-Za-z.+-]{1,32}$/, 'a version'),
      meta,
      project: fields.project,
      assets: checkAssets(fields.assets, 'assets'),
      beatmapSet: checkArchivedFile(
        fields.beatmapSet,
        'beatmapSet',
        PROJECT_ARCHIVE_LIMITS.beatmapSetBytes,
      ),
      ...(fields.website === undefined ? {} : { website: checkWebsite(fields.website, 'website') }),
    };
  });
  return problem === null && checked !== null ? checked : { problem: problem ?? 'unreadable' };
}

/**
 * What is wrong between a checked archive and its files: a file `assets` lists as packed that
 * the archive does not have (or of another size), a replay or beatmap set it describes and
 * the archive lacks, or a file the archive has that `project.json` does not list. A website
 * picture it lists may be missing, and one that is there is not compared here: the server judges
 * it by its bytes as it reads them. Null when they match.
 */
export function projectArchiveFilesProblem(
  archive: Pick<ProjectArchive, 'assets' | 'beatmapSet' | 'website'> & ReplayFiles,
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
  for (const { entry, file } of archivedReplays(archive)) {
    const what = 'replays' in archive ? 'a replay' : 'the replay';
    const problem = take(entry, file.bytes, what);
    if (problem !== null) return problem;
  }
  if (archive.beatmapSet !== null) {
    const problem = take(PROJECT_BEATMAP_SET_NAME, archive.beatmapSet.bytes, 'the beatmap set');
    if (problem !== null) return problem;
  }
  for (const picture of archive.website ?? []) files.delete(websiteEntryName(picture));
  const [extra] = files.keys();
  return extra === undefined ? null : `${shownName(extra)} is not a file the project lists`;
}
