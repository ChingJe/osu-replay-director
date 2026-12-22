/**
 * Reading and writing `.ordproject` files (zip archives of `project.json` and what the project
 * takes along, see core's `project/archive.ts`).
 *
 * A file to read comes from anyone, so it is read strictly, as a layout preset file is: the
 * directory is checked before anything is unpacked, every entry is unpacked counting the bytes
 * it actually gives, `project.json` is checked as a whole, and each file must be the one the
 * project lists, of the size listed, with the hash its description gives. An asset must also pass
 * the check the files the user adds pass. Any problem refuses the whole file. The files are only
 * checked, or written to the places a reader gives (temporary files, which the importer moves
 * into place once the whole file passed).
 *
 * Writing streams the archive to a temporary file beside the target, which then takes the
 * target's place at once; nothing is left behind on a failure.
 */

import { randomBytes } from 'node:crypto';
import { rename } from 'node:fs/promises';
import path from 'node:path';
import {
  PROJECT_ARCHIVE_FORMAT,
  PROJECT_ARCHIVE_LIMITS,
  PROJECT_ARCHIVE_VERSION,
  PROJECT_BEATMAP_SET_NAME,
  PROJECT_JSON_NAME,
  PROJECT_REPLAY_NAME,
  MAX_ASSETS,
  assetEntryName,
  checkProjectArchive,
  projectArchiveFilesProblem,
  projectArchiveProblem,
  shownName,
} from '@ord/core';
import type { LayoutPresetAsset, ProjectArchive } from '@ord/core';
import type yauzl from 'yauzl';
import { OrdError } from '../errors.ts';
import { readPackedAsset } from '../assets/packed-assets.ts';
import { inProcessChecks } from '../assets/media-check.ts';
import type { MediaChecks } from '../assets/media-check.ts';
import { filesystemFailure } from '../fs/failures.ts';
import { refuseNewer, refuseNewerArchive } from '../fs/newer-archive.ts';
import {
  ZipStream,
  createArchiveFile,
  removeFailedWrite,
  existingFile,
  openArchive,
  readDirectory,
  readEntryBytes,
  streamEntryToFile,
  utf8Strict,
} from '../fs/zip.ts';

const MISSING = 'That project file was not found.';

/** Why a file is refused; the message names no path. */
function refused(problem: string, cause?: unknown): OrdError {
  return new OrdError('INVALID_ARCHIVE', `This is not a usable project file: ${problem}.`, cause);
}

/** Where a reader wants the files of the archive written as they are read; null: only check. */
export interface ProjectArchiveTargets {
  /** Where to write the packed asset (a file that does not exist yet). */
  asset(asset: LayoutPresetAsset): string | null;
  /** Where to write the replay (`replay.osr`). */
  replay: string | null;
  /** Where to write the beatmap set's archive (`beatmapset.osz`). */
  beatmapSet: string | null;
}

const PROJECT_ENTRY = {
  name: PROJECT_JSON_NAME,
  limit: PROJECT_ARCHIVE_LIMITS.jsonBytes,
  format: PROJECT_ARCHIVE_FORMAT,
  version: PROJECT_ARCHIVE_VERSION,
  what: 'This project',
};

const NO_TARGETS: ProjectArchiveTargets = { asset: () => null, replay: null, beatmapSet: null };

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
    const { entries, byName } = await readDirectory(zip, 3 + MAX_ASSETS, refused);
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
    if (archive.replay !== null) {
      await readPlainFile(
        zip,
        byName.get(PROJECT_REPLAY_NAME)!,
        archive.replay,
        'replay',
        targets.replay,
      );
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
  replay: string | null;
  beatmapSet: string | null;
  /** Told of a half-written file that could not be removed after a failed write. */
  warn?(message: string, error?: unknown): void;
}

/** The most bytes a file name has on Linux (NAME_MAX); Windows and its 255 UTF-16 units allow more. */
const MAX_NAME_BYTES = 255;

/** A new name in the folder of `target` that starts with its name, cut when it would be too long. */
function temporaryBeside(target: string): string {
  const suffix = `.ord-tmp-${randomBytes(6).toString('hex')}`;
  let name = '';
  let bytes = suffix.length;
  for (const character of path.basename(target)) {
    bytes += Buffer.byteLength(character);
    if (bytes > MAX_NAME_BYTES) break;
    name += character;
  }
  return path.join(path.dirname(target), name + suffix);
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
    if (archive.replay !== null) await add(PROJECT_REPLAY_NAME, sources.replay, 'replay');
    if (archive.beatmapSet !== null) {
      await add(PROJECT_BEATMAP_SET_NAME, sources.beatmapSet, 'beatmap set');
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
