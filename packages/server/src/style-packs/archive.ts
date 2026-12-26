/**
 * Reading a `.ordstyle` file (a zip archive of a style pack, see core's `style-packs/archive.ts`).
 * A file to read comes from anyone, so it is read strictly: the directory is checked before
 * anything is unpacked (only the names a pack may have, plain files, no name twice, sizes and
 * compression ratios within the limits), every entry is unpacked counting the bytes it
 * actually gives (an entry that gives more or fewer than its header claims fails), and
 * `style.json` is checked as a whole by core's validator. Each picture must then pass the check
 * the library's pictures pass (its structure and limits, no animation) and be of the kind its
 * name says, within the size a pack's picture may have; each font must start with the bytes of
 * its kind. Nothing is trusted until all of this passed; with a staging folder the files are
 * also written there as they are read (the installer keeps the folder only for a sound pack).
 *
 * Every problem of a pack is listed with where it is (a JSON path in `style.json`, or the
 * entry's name); problems of the archive itself (not a zip, a name a pack may not have, a
 * file too large) refuse it with one.
 */

import { mkdir, open, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  MAX_COMPRESSION_RATIO,
  STYLE_ENTRY_LIMITS,
  STYLE_PACK_FORMAT_VERSION,
  STYLE_PACK_JSON_NAME,
  STYLE_PACK_LIMITS,
  isLaterVersion,
  shownName,
  styleArchiveProblem,
  styleJsonLimit,
  styleEntryKind,
  validateStylePack,
} from '@ord/core';
import type { StylePackError, ValidatedStylePack } from '@ord/core';
import type yauzl from 'yauzl';
import { checkPackFiles, packJsonValue } from './pack-files.ts';
import type { PackFile, PackFilesChecked } from './pack-files.ts';
import { OrdError } from '../errors.ts';
import { hashFile } from '../fs/file-hash.ts';
import { filesystemFailure } from '../fs/failures.ts';
import type { FileAccess } from '../fs/failures.ts';
import { isRecord } from '../fs/json-guards.ts';
import { existingFile, openZip, readDirectory, readEntryBytes, streamEntry } from '../fs/zip.ts';
import type { Streamed } from '../fs/zip.ts';

/** What reading a `.ordstyle` file gave. */
export type StyleArchiveRead =
  | {
      ok: true;
      /** The SHA-256 of the whole file, hex. */
      sha256: string;
      /** The file's size, bytes. */
      bytes: number;
      pack: ValidatedStylePack;
      /** The names of its files, as stored. */
      fileNames: string[];
    }
  | { ok: false; errors: StylePackError[]; omitted: number };

const MISSING = 'That style pack file was not found.';

function refused(problem: string): OrdError {
  return new OrdError('INVALID_ARCHIVE', problem);
}

function archiveError(problem: string): StyleArchiveRead {
  return { ok: false, errors: [{ path: '(file)', message: problem }], omitted: 0 };
}

/**
 * Reads and checks the `.ordstyle` file `file`. NOT_FOUND when there is no such file; every other
 * problem is in the answer (`ok: false`), at most `maxErrors` of them (an install lists 20). With `stage`, each file of the archive is also written
 * under that folder (which must exist; entries keep their names) as it is read.
 */
export async function readStylePackArchive(
  file: string,
  stage: string | null,
  maxErrors: number = STYLE_PACK_LIMITS.errors,
): Promise<StyleArchiveRead> {
  await existingFile(file, MISSING, 'the style pack file was not opened');
  // Reading for a preview writes nothing; only the install stages files.
  const [notDone, access]: [string, FileAccess] =
    stage === null
      ? ['the style pack was not previewed', 'read']
      : ['nothing was installed', 'both'];
  let size: number;
  let hashed: { sha256: string; bytes: number };
  try {
    size = (await stat(file)).size;
    // The size is checked before the file is read at all.
    if (size > STYLE_PACK_LIMITS.zipBytes) {
      return archiveError(`the file is larger than ${STYLE_PACK_LIMITS.zipBytes} bytes`);
    }
    hashed = await hashFile(file);
  } catch (error) {
    throw filesystemFailure(error, notDone, access) ?? error;
  }
  const { sha256, bytes } = hashed;
  let zip: yauzl.ZipFile;
  try {
    zip = await openZip(file);
  } catch (error) {
    const failure = filesystemFailure(error, notDone, access);
    if (failure !== null) throw failure;
    return archiveError('it is not a zip archive');
  }
  try {
    const read = await readOpened(zip, stage, maxErrors);
    return read.ok ? { ...read, sha256, bytes } : read;
  } catch (error) {
    if (error instanceof OrdError && error.code === 'INVALID_ARCHIVE') {
      return archiveError(error.message);
    }
    // A drive that is full or a refused permission is not a damaged file.
    const failure = filesystemFailure(error, notDone, access);
    if (failure !== null) throw failure;
    return archiveError('it is damaged');
  } finally {
    zip.close();
  }
}

async function readOpened(
  zip: yauzl.ZipFile,
  stage: string | null,
  maxErrors: number,
): Promise<PackFilesChecked> {
  const { entries, byName } = await readDirectory(zip, STYLE_PACK_LIMITS.entries, refused);
  const json = await jsonIfReadable(zip, byName.get(STYLE_PACK_JSON_NAME));
  const newer = newerPack(json);
  if (newer !== null) return newer;
  const jsonLimit = styleJsonLimit(json);
  const problem = styleArchiveProblem(entries, jsonLimit);
  if (problem !== null) throw refused(problem);

  const files: PackFile[] = [];
  let total = 0;
  for (const { name } of entries) {
    const kind = styleEntryKind(name)!;
    const limit = kind === 'json' ? jsonLimit : STYLE_ENTRY_LIMITS[kind];
    const chunks: Buffer[] = [];
    const sink = stage === null ? null : await openStaged(stage, name);
    let streamed: Streamed;
    try {
      const keep = kind === 'license' ? null : chunks;
      streamed = await streamEntry(zip, byName.get(name)!, limit, sink, keep, (message) =>
        refused(message),
      );
    } finally {
      await sink?.close();
    }
    total += streamed.length;
    if (total > STYLE_PACK_LIMITS.unpackedBytes)
      throw refused('its files are larger than they may be');
    if (streamed.length > MAX_COMPRESSION_RATIO * Math.max(1, byName.get(name)!.compressedSize)) {
      throw refused(
        `${shownName(name)} unpacks to more than ${MAX_COMPRESSION_RATIO} times its size`,
      );
    }
    files.push({
      name,
      content: Buffer.concat(chunks, streamed.length),
      head: streamed.head,
    });
  }
  return checkPackFiles(files, maxErrors);
}

/** The value of the `style.json` in `entry`; undefined when there is none that can be read. */
async function jsonIfReadable(
  zip: yauzl.ZipFile,
  entry: yauzl.Entry | undefined,
): Promise<unknown> {
  if (entry === undefined) return undefined;
  try {
    return packJsonValue(await readEntryBytes(zip, entry, STYLE_ENTRY_LIMITS.json, refused));
  } catch {
    return undefined;
  }
}

/**
 * What a pack of a later format is refused with, before its files are held to the rules of this one;
 * null for any other pack.
 */
function newerPack(json: unknown): PackFilesChecked | null {
  if (!isRecord(json) || !isLaterVersion(json.formatVersion, STYLE_PACK_FORMAT_VERSION))
    return null;
  const checked = validateStylePack(json, []);
  return checked.ok ? null : checked;
}

async function openStaged(stage: string, name: string) {
  const target = path.join(stage, ...name.split('/'));
  await mkdir(path.dirname(target), { recursive: true });
  return open(target, 'wx');
}
