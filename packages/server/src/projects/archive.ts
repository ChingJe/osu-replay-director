/**
 * Reading and writing `.ordproject` files (zip archives of `project.json` and what the project
 * takes along, see core's `project/archive.ts`).
 *
 * A file to read comes from anyone, so it is read strictly, as a layout preset file is: the
 * directory is checked before anything is unpacked, every entry is unpacked counting the bytes
 * it actually gives, `project.json` is checked as a whole, and each file must be the one the
 * project lists, of the size listed, with the hash its description gives. An asset must also pass
 * the check the files the user adds pass. Any problem refuses the whole file, but a website
 * picture that is missing or holds other bytes is left out. The files are only checked, or written
 * to the places a reader gives (temporary files, moved into place once the whole file passed).
 *
 * Writing streams the archive to a temporary file beside the target, which then takes the
 * target's place at once; nothing is left behind on a failure.
 */

import { rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  PROJECT_ARCHIVE_ENTRIES,
  PROJECT_ARCHIVE_FORMAT,
  PROJECT_ARCHIVE_LIMITS,
  PROJECT_ARCHIVE_PAIR_VERSION,
  PROJECT_BEATMAP_SET_NAME,
  PROJECT_JSON_NAME,
  ReplayParseError,
  archivedReplays,
  assetEntryName,
  checkProjectArchive,
  projectArchiveFilesProblem,
  projectArchiveProblem,
  readOsrHeader,
  shownName,
  websiteEntryName,
} from '@ord/core';
import type {
  ArchivedFile,
  ArchivedPicture,
  LayoutPresetAsset,
  ProjectArchive,
  ReplayHeader,
} from '@ord/core';
import type yauzl from 'yauzl';
import { OrdError } from '../errors.ts';
import { readPackedAsset } from '../assets/packed-assets.ts';
import { inProcessChecks } from '../assets/media-check.ts';
import type { MediaChecks } from '../assets/media-check.ts';
import { filesystemFailure } from '../fs/failures.ts';
import { temporaryBeside } from '../fs/fitting-name.ts';
import { refuseNewer, refuseNewerArchive } from '../fs/newer-archive.ts';
import {
  ZipStream,
  createArchiveFile,
  removeFailedWrite,
  existingFile,
  openArchive,
  readDirectory,
  readEntryBytes,
  streamEntry,
  streamEntryToFile,
  utf8Strict,
} from '../fs/zip.ts';
import { readWebsitePictures } from './website-archive.ts';

const MISSING = 'That project file was not found.';

/** Why a file is refused; the message names no path. */
function refused(problem: string, cause?: unknown): OrdError {
  return new OrdError('INVALID_ARCHIVE', `This is not a usable project file: ${problem}.`, cause);
}

/** Where a reader wants the files of the archive written as they are read; null: only check. */
export interface ProjectArchiveTargets {
  /** Where to write the packed asset (a file that does not exist yet). */
  asset(asset: LayoutPresetAsset): string | null;
  /** Where to write a replay the archive lists. */
  replay(file: ArchivedFile): string | null;
  /** Told what each replay of a project of two says of itself. */
  replayRead?(file: ArchivedFile, header: ReplayHeader): void;
  /** Where to write the beatmap set's archive (`beatmapset.osz`). */
  beatmapSet: string | null;
  /** Where to write a website picture that passed its check. */
  website(picture: ArchivedPicture): string | null;
}

const PROJECT_ENTRY = {
  name: PROJECT_JSON_NAME,
  limit: PROJECT_ARCHIVE_LIMITS.jsonBytes,
  format: PROJECT_ARCHIVE_FORMAT,
  version: PROJECT_ARCHIVE_PAIR_VERSION,
  what: 'This project',
};

/** Writes nothing. */
export const NO_TARGETS: ProjectArchiveTargets = {
  asset: () => null,
  replay: () => null,
  beatmapSet: null,
  website: () => null,
};

/** Reads one non-asset file of the archive, checking its size and SHA-256; written to `place`. */
async function readPlainFile(
  zip: yauzl.ZipFile,
  entry: yauzl.Entry,
  described: { bytes: number; sha256: string },
  what: string,
  place: string | null,
): Promise<number> {
  const streamed = await streamEntryToFile(zip, entry, described.bytes, place, refused);
  if (streamed.length !== described.bytes) throw refused(`the ${what} is not the size listed`);
  if (streamed.sha256 !== described.sha256) throw refused(`the ${what} is not the file listed`);
  return streamed.length;
}

/**
 * Reads the replays of a project of two as {@link readPlainFile} does, and refuses one that is not a
 * replay or is of another beatmap than the project or the other.
 */
async function readPairReplays(
  zip: yauzl.ZipFile,
  byName: ReadonlyMap<string, yauzl.Entry>,
  archive: ProjectArchive,
  targets: ProjectArchiveTargets,
): Promise<void> {
  let beatmap = archive.meta.beatmapMd5;
  for (const { entry, file } of archivedReplays(archive)) {
    const chunks: Buffer[] = [];
    const streamed = await streamEntry(zip, byName.get(entry)!, file.bytes, null, chunks, refused);
    if (streamed.length !== file.bytes) throw refused('a replay is not the size listed');
    if (streamed.sha256 !== file.sha256) throw refused('a replay is not the file listed');
    const bytes = Buffer.concat(chunks, streamed.length);
    let header: ReplayHeader;
    try {
      header = readOsrHeader(bytes);
    } catch (error) {
      if (!(error instanceof ReplayParseError)) throw error;
      throw refused('a replay in it cannot be read', error);
    }
    const md5 = header.beatmapMd5?.toLowerCase() ?? null;
    if (md5 === null || (beatmap !== null && md5 !== beatmap)) {
      throw refused('a replay in it is of another beatmap');
    }
    beatmap = md5;
    targets.replayRead?.(file, header);
    const place = targets.replay(file);
    if (place !== null) await writeFile(place, bytes, { flag: 'wx' });
  }
}

/**
 * Reads and checks the `.ordproject` file `file`: NOT_FOUND when there is no such file,
 * INVALID_ARCHIVE when it is not a valid project file. Each file is written where `targets` says,
 * if anywhere; on a failure, the files written are the caller's to remove.
 */
export async function readProjectArchive(
  file: string,
  targets: ProjectArchiveTargets = NO_TARGETS,
  media: MediaChecks = inProcessChecks,
): Promise<ProjectArchive> {
  await existingFile(file, MISSING, 'the project file was not opened');
  const zip = await openArchive(file, refused);
  try {
    const { entries, byName } = await readDirectory(zip, PROJECT_ARCHIVE_ENTRIES, refused);
    const problem = projectArchiveProblem(entries);
    if (problem !== null) {
      await refuseNewerArchive(zip, byName, PROJECT_ENTRY);
      throw refused(problem);
    }
    const json = await readEntryBytes(
      zip,
      byName.get(PROJECT_JSON_NAME)!,
      PROJECT_ARCHIVE_LIMITS.jsonBytes,
      refused,
    );
    let parsed: unknown;
    try {
      parsed = JSON.parse(utf8Strict.decode(json));
    } catch {
      throw refused(`${PROJECT_JSON_NAME} is not JSON text`);
    }
    refuseNewer(parsed, PROJECT_ENTRY);
    const archive = checkProjectArchive(parsed);
    if ('problem' in archive) throw refused(shownName(archive.problem));
    const mismatch = projectArchiveFilesProblem(archive, entries);
    if (mismatch !== null) throw refused(mismatch);
    let assets = 0;
    for (const asset of archive.assets.filter((listed) => listed.packed)) {
      assets += await readPackedAsset({
        zip,
        entry: byName.get(assetEntryName(asset))!,
        asset,
        place: targets.asset(asset),
        maxBytes: PROJECT_ARCHIVE_LIMITS.assetBytes,
        scratchPrefix: 'ord-project-',
        refused,
        media,
      });
      if (assets > PROJECT_ARCHIVE_LIMITS.assetsTotalBytes) {
        throw refused('its files are larger than they may be');
      }
    }
    if (archive.version === PROJECT_ARCHIVE_PAIR_VERSION) {
      await readPairReplays(zip, byName, archive, targets);
    } else {
      for (const { entry, file: listed } of archivedReplays(archive)) {
        await readPlainFile(zip, byName.get(entry)!, listed, 'replay', targets.replay(listed));
      }
    }
    if (archive.beatmapSet !== null) {
      await readPlainFile(
        zip,
        byName.get(PROJECT_BEATMAP_SET_NAME)!,
        archive.beatmapSet,
        'beatmap set',
        targets.beatmapSet,
      );
    }
    await readWebsitePictures(zip, byName, archive.website ?? [], targets.website, refused);
    return archive;
  } catch (error) {
    if (error instanceof OrdError) throw error;
    throw (
      filesystemFailure(error, 'nothing was imported', 'both') ?? refused('it is damaged', error)
    );
  } finally {
    zip.close();
  }
}

/** The files a project archive is written with: where each file to pack is. */
export interface ProjectArchiveSources {
  /** The file of a packed asset. */
  asset(asset: LayoutPresetAsset): string;
  /** The file of a replay the archive lists. */
  replay(file: ArchivedFile): string | null;
  beatmapSet: string | null;
  /** The file of a website picture the archive lists. */
  website(picture: ArchivedPicture): string | null;
  /** Told of a half-written file that could not be removed after a failed write. */
  warn?(message: string, error?: unknown): void;
}

/**
 * Writes `archive` and the files it lists (`sources` names each one's file) as the `.ordproject`
 * file `file`: streamed to a temporary file beside it, which then takes its place; nothing is
 * left behind on a failure. NOT_FOUND when a file it lists is missing.
 */
export async function writeProjectArchive(
  file: string,
  archive: Readonly<ProjectArchive>,
  sources: ProjectArchiveSources,
): Promise<void> {
  const target = path.resolve(file);
  const temporary = temporaryBeside(target);
  const handle = await createArchiveFile(temporary);
  try {
    const zip = new ZipStream(handle);
    await zip.addDeflated(PROJECT_JSON_NAME, Buffer.from(JSON.stringify(archive), 'utf-8'));
    const add = async (name: string, source: string | null, what: string): Promise<void> => {
      if (source === null) throw new OrdError('NOT_FOUND', `The ${what} is not in the library.`);
      try {
        await zip.addStoredFile(name, source);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        throw new OrdError('NOT_FOUND', `The ${what} is not in the library.`, error);
      }
    };
    for (const asset of archive.assets.filter((listed) => listed.packed)) {
      await add(assetEntryName(asset), sources.asset(asset), `file ${shownName(asset.name)}`);
    }
    for (const { entry, file: listed } of archivedReplays(archive)) {
      await add(entry, sources.replay(listed), 'replay');
    }
    if (archive.beatmapSet !== null) {
      await add(PROJECT_BEATMAP_SET_NAME, sources.beatmapSet, 'beatmap set');
    }
    for (const picture of archive.website ?? []) {
      await add(websiteEntryName(picture), sources.website(picture), 'website picture');
    }
    await zip.finish();
    await handle.close();
    await rename(temporary, target);
  } catch (error) {
    await handle.close().catch(() => {});
    await removeFailedWrite(temporary, sources.warn ?? (() => {}));
    throw filesystemFailure(error, 'the file was not written', 'write') ?? error;
  }
}
