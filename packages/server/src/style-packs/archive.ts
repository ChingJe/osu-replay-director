/**
 * Reading a `.ordstyle` file (a zip archive of a style pack, see core's `style-pack/archive.ts`).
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
  STYLE_PACK_JSON_NAME,
  STYLE_PACK_LIMITS,
  fontBytesMatch,
  shownName,
  styleArchiveProblem,
  styleEntryKind,
  validateStylePack,
} from '@ord/core';
import type { ArchiveEntry, ImageInfo, StylePackError, ValidatedStylePack } from '@ord/core';
import type yauzl from 'yauzl';
import { checkImage } from '../assets/image-check.ts';
import { OrdError } from '../errors.ts';
import { hashFile } from '../fs/file-hash.ts';
import {
  entryKind,
  existingFile,
  listEntries,
  openZip,
  streamEntry,
  utf8Strict,
} from '../fs/zip.ts';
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

/** The extension a picture of each kind has in a pack. */
const IMAGE_EXTENSIONS: Readonly<Record<string, string>> = {
  png: 'png',
  jpeg: 'jpg',
  webp: 'webp',
};

function refused(problem: string): OrdError {
  return new OrdError('INVALID_ARCHIVE', problem);
}

function archiveError(problem: string): StyleArchiveRead {
  return { ok: false, errors: [{ path: '(file)', message: problem }], omitted: 0 };
}

/**
 * Reads and checks the `.ordstyle` file `file`. NOT_FOUND when there is no such file; every other
 * problem is in the answer (`ok: false`). With `stage`, each file of the archive is also written
 * under that folder (which must exist; entries keep their names) as it is read.
 */
export async function readStylePackArchive(
  file: string,
  stage: string | null,
): Promise<StyleArchiveRead> {
  await existingFile(file, MISSING);
  // The size is checked before the file is read at all.
  if ((await stat(file)).size > STYLE_PACK_LIMITS.zipBytes) {
    return archiveError(`the file is larger than ${STYLE_PACK_LIMITS.zipBytes} bytes`);
  }
  const { sha256, bytes } = await hashFile(file);
  let zip: yauzl.ZipFile;
  try {
    zip = await openZip(file);
  } catch {
    return archiveError('it is not a zip archive');
  }
  try {
    const read = await readOpened(zip, stage);
    return read.ok ? { ...read, sha256, bytes } : read;
  } catch (error) {
    if (error instanceof OrdError && error.code === 'INVALID_ARCHIVE') {
      return archiveError(error.message);
    }
    return archiveError('it is damaged');
  } finally {
    zip.close();
  }
}

type Opened =
  | { ok: true; pack: ValidatedStylePack; fileNames: string[] }
  | { ok: false; errors: StylePackError[]; omitted: number };

async function readOpened(zip: yauzl.ZipFile, stage: string | null): Promise<Opened> {
  const raw = await listEntries(zip, STYLE_PACK_LIMITS.entries, (problem) => refused(problem));
  const byName = new Map<string, yauzl.Entry>();
  const entries: ArchiveEntry[] = [];
  for (const entry of raw) {
    if (entry.isEncrypted()) throw refused('a file in it is encrypted');
    let name: string;
    try {
      name = utf8Strict.decode(entry.fileName as unknown as Buffer);
    } catch {
      throw refused('a file in it has a name that is not UTF-8');
    }
    entries.push({
      name,
      kind: entryKind(name, entry.externalFileAttributes),
      size: entry.uncompressedSize,
      packedSize: entry.compressedSize,
    });
    byName.set(name, entry);
  }
  const problem = styleArchiveProblem(entries);
  if (problem !== null) throw refused(problem);

  const problems: StylePackError[] = [];
  let json: unknown;
  let total = 0;
  for (const { name } of entries) {
    const kind = styleEntryKind(name)!;
    const limit = STYLE_ENTRY_LIMITS[kind];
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
    const content = Buffer.concat(chunks, streamed.length);
    if (kind === 'json') {
      json = parseJson(content, problems);
    } else if (kind === 'image' || kind === 'preview') {
      const message = await imageProblem(content, name, kind === 'preview');
      if (message !== null) problems.push({ path: name, message });
    } else if (kind === 'font') {
      const extension = name.slice(name.lastIndexOf('.') + 1);
      if (!fontBytesMatch(extension, streamed.head)) {
        problems.push({ path: name, message: `is not a ${extension} font file` });
      }
    }
  }
  const fileNames = entries.map((entry) => entry.name);
  const result = json === undefined ? null : validateStylePack(json, fileNames);
  if (result?.ok && problems.length === 0) {
    return { ok: true, pack: result.pack, fileNames };
  }
  const found = result === null || result.ok ? [] : result.errors;
  const all = [...found, ...problems];
  const errors = all.slice(0, STYLE_PACK_LIMITS.errorsShown);
  const omitted = (result === null || result.ok ? 0 : result.omitted) + all.length - errors.length;
  return { ok: false, errors, omitted };
}

function parseJson(content: Buffer, problems: StylePackError[]): unknown {
  try {
    return JSON.parse(utf8Strict.decode(content));
  } catch {
    problems.push({ path: STYLE_PACK_JSON_NAME, message: 'is not valid JSON text' });
    return undefined;
  }
}

/** What is wrong with a picture of the pack; null when it is sound. */
async function imageProblem(
  content: Buffer,
  name: string,
  preview: boolean,
): Promise<string | null> {
  let info: ImageInfo;
  try {
    info = await checkImage(content);
  } catch (error) {
    if (error instanceof OrdError) return error.message;
    throw error;
  }
  const extension = name.slice(name.lastIndexOf('.') + 1);
  if (IMAGE_EXTENSIONS[info.type] !== extension) {
    return `is a ${info.type} picture, not a .${extension} file`;
  }
  if (info.frames !== 1) return 'is an animation; pictures of a style pack are still';
  const maxWidth = preview ? STYLE_PACK_LIMITS.previewWidth : STYLE_PACK_LIMITS.imageSide;
  const maxHeight = preview ? STYLE_PACK_LIMITS.previewHeight : STYLE_PACK_LIMITS.imageSide;
  if (info.width > maxWidth || info.height > maxHeight) {
    return `is ${info.width}×${info.height} pixels, larger than ${maxWidth}×${maxHeight}`;
  }
  return null;
}

async function openStaged(stage: string, name: string) {
  const target = path.join(stage, ...name.split('/'));
  await mkdir(path.dirname(target), { recursive: true });
  return open(target, 'wx');
}
