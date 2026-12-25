/**
 * Reading and writing zip archives for the files the application takes along (`.ordlayout`,
 * `.ordproject`): the parts every such format shares. A file to read comes from anyone, so it is
 * opened strictly: names stay raw until the caller has checked them, entries are unpacked
 * counting the bytes they actually give (an entry that gives more or fewer than its header
 * claims fails), and nothing is held in memory unless the caller asks. Writing streams the
 * archive to a file entry by entry, with fixed entry times so that the same content always gives
 * the same bytes.
 */

import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, open, rm, stat } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { MAX_COMPRESSION_RATIO } from '@ord/core';
import type { ArchiveEntry } from '@ord/core';
import yauzl from 'yauzl';
import { OrdError } from '../errors.ts';
import { filesystemFailure } from './failures.ts';

/** Makes the error for a file that is refused, with `problem` saying why (naming no path). */
export type Refuse = (problem: string, cause?: unknown) => OrdError;

export const utf8Strict = new TextDecoder('utf-8', { fatal: true });

/** The kind of an entry by its name and the file mode its Unix attributes give. */
function entryKind(name: string, externalAttributes: number): ArchiveEntry['kind'] {
  const mode = (externalAttributes >>> 16) & 0o170000;
  if (mode === 0o120000) return 'symlink';
  if (name.endsWith('/') || name.endsWith('\\') || mode === 0o040000) return 'directory';
  if (mode !== 0 && mode !== 0o100000) return 'other';
  return 'file';
}

export function openZip(file: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(
      file,
      // Raw names, checked here; data whose length differs from its header fails the read.
      { lazyEntries: true, autoClose: false, decodeStrings: false, validateEntrySizes: true },
      (error, zip) => (error ? reject(error) : resolve(zip)),
    );
  });
}

/**
 * Opens the archive `file` for reading. A failure of the file system (a refused permission) is
 * reported as one ({@link filesystemFailure}); any other failure means it is not a zip archive.
 */
export async function openArchive(file: string, refused: Refuse): Promise<yauzl.ZipFile> {
  try {
    return await openZip(file);
  } catch (error) {
    throw (
      filesystemFailure(error, 'nothing was imported', 'read') ??
      refused('it is not a zip archive', error)
    );
  }
}

/** The fixed part of a local file header, before the name and the extra field. */
const LOCAL_HEADER_BYTES = 30;

/**
 * Why the entries of an archive cannot all be what they say, or null. Each entry's packed data
 * lies after its local header (at least the fixed part and its name), so the data of an entry
 * must end before the next entry's header begins, and the last one inside the file. An archive
 * whose entries share or overlap their bytes (several entries pointing at one deflate stream,
 * each claiming a large packed size) would make the sizes in its directory meaningless, and with
 * them every check of a compression ratio. No tool writes such an archive.
 */
function overlapProblem(entries: readonly yauzl.Entry[], fileSize: number): string | null {
  const ranges = entries
    .map((entry) => ({
      start: entry.relativeOffsetOfLocalHeader,
      end:
        entry.relativeOffsetOfLocalHeader +
        LOCAL_HEADER_BYTES +
        (entry.fileName as unknown as Buffer).length +
        entry.compressedSize,
    }))
    .sort((a, b) => a.start - b.start);
  for (let i = 0; i < ranges.length; i++) {
    const next = ranges[i + 1]?.start ?? fileSize;
    if (ranges[i]!.end > next) return 'some of the files in it overlap';
  }
  return null;
}

/**
 * Every entry of `zip`'s directory, stopping (with an error) past `limit` entries or when the
 * entries overlap (see {@link overlapProblem}).
 */
export function listEntries(
  zip: yauzl.ZipFile,
  limit: number,
  refused: Refuse,
): Promise<yauzl.Entry[]> {
  return new Promise((resolve, reject) => {
    const entries: yauzl.Entry[] = [];
    zip.on('error', reject);
    zip.on('end', () => {
      const problem = overlapProblem(entries, zip.fileSize);
      if (problem === null) resolve(entries);
      else reject(refused(problem));
    });
    zip.on('entry', (entry: yauzl.Entry) => {
      entries.push(entry);
      if (entries.length > limit) {
        reject(refused(`the file has more than ${limit} entries`));
        return;
      }
      zip.readEntry();
    });
    zip.readEntry();
  });
}

/** The directory of an archive as the readers check it. */
export interface ArchiveDirectory {
  /** What each entry says of itself; the names are checked by the caller. */
  entries: ArchiveEntry[];
  /** The zip reader's entry for each name, to unpack it. */
  byName: Map<string, yauzl.Entry>;
}

/**
 * The directory of `zip` ({@link listEntries}, so at most `limit` entries and none overlapping),
 * with each entry described as {@link ArchiveEntry} for the format's own checks. Refuses (with
 * `refused`) an encrypted entry and a name that is not UTF-8, which no check of names can judge.
 */
export async function readDirectory(
  zip: yauzl.ZipFile,
  limit: number,
  refused: Refuse,
): Promise<ArchiveDirectory> {
  const listed = await listEntries(zip, limit, refused);
  const byName = new Map<string, yauzl.Entry>();
  const entries: ArchiveEntry[] = [];
  for (const entry of listed) {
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
  return { entries, byName };
}

export function entryStream(
  zip: yauzl.ZipFile,
  entry: yauzl.Entry,
): Promise<NodeJS.ReadableStream> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => (error ? reject(error) : resolve(stream)));
  });
}

/** What streaming an entry gave: its length, SHA-256 and first bytes. */
export interface Streamed {
  length: number;
  sha256: string;
  head: Uint8Array;
}

/** The fewest leading bytes that tell every kind of packed file. */
const HEAD_BYTES = 16;

/**
 * Streams the unpacked bytes of `entry`, counting them as they come (more than `limit` stops the
 * read; the zip reader also fails an entry whose data differs from the size its header claims),
 * hashing them, writing them to `sink` and keeping them in `keep` when given.
 */
export async function streamEntry(
  zip: yauzl.ZipFile,
  entry: yauzl.Entry,
  limit: number,
  sink: FileHandle | null,
  keep: Buffer[] | null,
  refused: Refuse,
): Promise<Streamed> {
  const stream = (await entryStream(zip, entry)) as NodeJS.ReadableStream & { destroy(): void };
  const hash = createHash('sha256');
  const head: number[] = [];
  let length = 0;
  try {
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      length += chunk.length;
      if (length > limit) throw refused('a file in it is larger than it may be');
      hash.update(chunk);
      for (let i = 0; head.length < HEAD_BYTES && i < chunk.length; i++) head.push(chunk[i]!);
      keep?.push(chunk);
      if (sink !== null) await sink.write(chunk);
    }
  } finally {
    stream.destroy();
  }
  return { length, sha256: hash.digest('hex'), head: new Uint8Array(head) };
}

/** The unpacked bytes of `entry` (see {@link streamEntry}; more than `limit` fails). */
export async function readEntryBytes(
  zip: yauzl.ZipFile,
  entry: yauzl.Entry,
  limit: number,
  refused: Refuse,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  const streamed = await streamEntry(zip, entry, limit, null, chunks, refused);
  return Buffer.concat(chunks, streamed.length);
}

/**
 * Streams `entry` (see {@link streamEntry}) into the new file `place`, which must not exist yet;
 * null: only checks it. The file is closed when it is done, or fails.
 */
export async function streamEntryToFile(
  zip: yauzl.ZipFile,
  entry: yauzl.Entry,
  limit: number,
  place: string | null,
  refused: Refuse,
): Promise<Streamed> {
  const sink = place === null ? null : await open(place, 'wx');
  try {
    return await streamEntry(zip, entry, limit, sink, null, refused);
  } finally {
    await sink?.close();
  }
}

/**
 * Creates the new file `place` that an archive is written to (it must not exist yet). A failure
 * of the file system is reported as one ({@link filesystemFailure}).
 */
export async function createArchiveFile(place: string): Promise<FileHandle> {
  try {
    return await open(place, 'wx');
  } catch (error) {
    throw filesystemFailure(error, 'the file was not written', 'write') ?? error;
  }
}

/**
 * Removes `file`, a half-written file after a failed write. A failure to remove it is reported
 * through `warn` and never thrown: the write's own error is the one the user must see.
 */
export async function removeFailedWrite(
  file: string,
  warn: (message: string, error?: unknown) => void,
): Promise<void> {
  try {
    await rm(file, { force: true });
  } catch (error) {
    warn(`The half-written file ${path.basename(file)} could not be removed.`, error);
  }
}

/** A file of its own in a new folder (named from `prefix`) of the system's temporary folder, and its removal. */
export async function scratchFile(
  prefix: string,
): Promise<{ file: string; remove: () => Promise<void> }> {
  const folder = await mkdtemp(path.join(tmpdir(), prefix));
  return {
    file: path.join(folder, 'scratch'),
    remove: () => rm(folder, { recursive: true, force: true }),
  };
}

/**
 * Throws NOT_FOUND (with the message `missing`) when `file` is not a file; a refused permission
 * is reported as such ({@link filesystemFailure}, `done` saying what was left undone), not as a
 * missing file.
 */
export async function existingFile(file: string, missing: string, done: string): Promise<void> {
  let isFile = false;
  try {
    isFile = (await stat(file)).isFile();
  } catch (error) {
    throw filesystemFailure(error, done, 'read') ?? new OrdError('NOT_FOUND', missing, error);
  }
  if (!isFile) throw new OrdError('NOT_FOUND', missing);
}

/** The DOS date of 1980-01-01 00:00: every entry gets it, so the bytes never depend on the clock. */
const DOS_DATE_TIME = 0x00210000;
/** Version 2.0 (deflate); "made by" Unix, so that the attributes below are read as a file mode. */
const VERSION_NEEDED = 20;
const VERSION_MADE_BY = (3 << 8) | 20;
/** A regular file, readable by everyone. */
const FILE_ATTRIBUTES = (0o100644 << 16) >>> 0;
/** The entry's name is UTF-8. */
const UTF8_FLAG = 0x0800;
/** The entry's checksum and sizes follow its data (they are known only once it is written). */
const DESCRIPTOR_FLAG = 0x0008;

/** An entry written, for the central directory. */
interface Written {
  name: Buffer;
  flags: number;
  method: number;
  crc: number;
  packed: number;
  size: number;
  offset: number;
}

/**
 * What {@link ZipStream.addDeflated} writes of `data`: deflated, or with `storeOverRatio` stored
 * when it would deflate to less than the share of its size that the readers of style packs accept.
 */
export function packedData(
  data: Uint8Array,
  storeOverRatio: boolean,
): { packed: Uint8Array; stored: boolean } {
  const deflated = zlib.deflateRawSync(data);
  const stored =
    storeOverRatio && data.length > MAX_COMPRESSION_RATIO * Math.max(1, deflated.length);
  return { packed: stored ? data : deflated, stored };
}

/** Writes a zip archive to `handle`, entry by entry (no Zip64: a layout preset is at most ~1 GB). */
export class ZipStream {
  readonly #handle: FileHandle;
  readonly #written: Written[] = [];
  #offset = 0;

  constructor(handle: FileHandle) {
    this.#handle = handle;
  }

  async #write(bytes: Uint8Array): Promise<void> {
    await this.#handle.write(bytes);
    this.#offset += bytes.length;
  }

  #localHeader(entry: Omit<Written, 'offset'>): Buffer {
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(VERSION_NEEDED, 4);
    header.writeUInt16LE(entry.flags, 6);
    header.writeUInt16LE(entry.method, 8);
    header.writeUInt32LE(DOS_DATE_TIME, 10);
    header.writeUInt32LE(entry.crc, 14);
    header.writeUInt32LE(entry.packed, 18);
    header.writeUInt32LE(entry.size, 22);
    header.writeUInt16LE(entry.name.length, 26);
    return header;
  }

  /**
   * Adds `data` deflated (small data, in memory), or stored with `storeOverRatio` (see
   * {@link packedData}).
   */
  async addDeflated(
    name: string,
    data: Uint8Array,
    options: { storeOverRatio?: boolean } = {},
  ): Promise<void> {
    const { packed, stored } = packedData(data, options.storeOverRatio === true);
    const entry = {
      name: Buffer.from(name, 'utf-8'),
      flags: UTF8_FLAG,
      method: stored ? 0 : 8,
      crc: zlib.crc32(data),
      packed: packed.length,
      size: data.length,
    };
    this.#written.push({ ...entry, offset: this.#offset });
    await this.#write(this.#localHeader(entry));
    await this.#write(entry.name);
    await this.#write(packed);
  }

  /** Adds the file `source`, stored and streamed; its checksum and size follow its data. */
  async addStoredFile(name: string, source: string): Promise<void> {
    const entry = {
      name: Buffer.from(name, 'utf-8'),
      flags: UTF8_FLAG | DESCRIPTOR_FLAG,
      method: 0,
      crc: 0,
      packed: 0,
      size: 0,
    };
    const offset = this.#offset;
    await this.#write(this.#localHeader(entry));
    await this.#write(entry.name);
    let crc = 0;
    let size = 0;
    for await (const chunk of createReadStream(source) as AsyncIterable<Buffer>) {
      crc = zlib.crc32(chunk, crc);
      size += chunk.length;
      await this.#write(chunk);
    }
    const descriptor = Buffer.alloc(16);
    descriptor.writeUInt32LE(0x08074b50, 0);
    descriptor.writeUInt32LE(crc, 4);
    descriptor.writeUInt32LE(size, 8);
    descriptor.writeUInt32LE(size, 12);
    await this.#write(descriptor);
    this.#written.push({ ...entry, crc, packed: size, size, offset });
  }

  /** Writes the central directory, and `comment` (ASCII) as the archive's comment. */
  async finish(comment = ''): Promise<void> {
    const start = this.#offset;
    for (const entry of this.#written) {
      const header = Buffer.alloc(46);
      header.writeUInt32LE(0x02014b50, 0);
      header.writeUInt16LE(VERSION_MADE_BY, 4);
      header.writeUInt16LE(VERSION_NEEDED, 6);
      header.writeUInt16LE(entry.flags, 8);
      header.writeUInt16LE(entry.method, 10);
      header.writeUInt32LE(DOS_DATE_TIME, 12);
      header.writeUInt32LE(entry.crc, 16);
      header.writeUInt32LE(entry.packed, 20);
      header.writeUInt32LE(entry.size, 24);
      header.writeUInt16LE(entry.name.length, 28);
      header.writeUInt32LE(FILE_ATTRIBUTES, 38);
      header.writeUInt32LE(entry.offset, 42);
      await this.#write(header);
      await this.#write(entry.name);
    }
    const end = Buffer.alloc(22 + comment.length);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(this.#written.length, 8);
    end.writeUInt16LE(this.#written.length, 10);
    end.writeUInt32LE(this.#offset - start, 12);
    end.writeUInt32LE(start, 16);
    end.writeUInt16LE(comment.length, 20);
    end.write(comment, 22, 'ascii');
    await this.#write(end);
  }
}
