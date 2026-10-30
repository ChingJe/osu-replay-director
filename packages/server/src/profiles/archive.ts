/**
 * Reading and writing `.ordprofile` files (zip archives of `profile.json` and the files a profile
 * packs, see core's `profile/archive.ts`).
 *
 * A file to read comes from anyone, so it is read strictly: the directory is checked before
 * anything is unpacked (only `profile.json` and `assets/<sha256>.<ext>`, plain files, no name
 * twice, sizes and compression ratios within the limits), every entry is unpacked counting the
 * bytes it actually gives (an entry that gives more or fewer than its header claims fails),
 * `profile.json` is migrated and checked as a whole, and each packed file must be one the profile
 * lists, of the size listed, with the hash its name gives and the leading bytes of its kind; a
 * picture or video must also pass the check the files the user adds pass (`checkImage`: its
 * structure and the picture limits, 20 MB at most; `checkVideoFile`: its container and the video
 * limits, 300 MB at most). Any problem refuses the whole file. Packed files are streamed (only
 * a picture is held in memory, to be checked; a video is checked in the file it is written to, or
 * in a temporary file of its own when it is only checked): they are only checked, or written to
 * the places a reader gives (temporary files the importer renames into place once the
 * whole file passed).
 *
 * Writing streams the archive (`profile.json` deflated, the packed files, which are compressed
 * already, stored, with their size and checksum after their data) to a temporary file beside the
 * target, which then takes the target's place at once. Entries have fixed times, so that the same
 * profile always gives the same bytes.
 */

import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, open, rename, rm, stat } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  IMAGE_LIMITS,
  MAX_ASSETS,
  PROFILE_JSON_NAME,
  PROFILE_LIMITS,
  VIDEO_LIMITS,
  VIDEO_TYPES,
  archiveAssetsProblem,
  archiveProblem,
  assetEntryHash,
  assetEntryName,
  assetTypeOfBytes,
  readProfileJson,
  shownName,
} from '@ord/core';
import type { ArchiveEntry, Profile, ProfileAsset } from '@ord/core';
import yauzl from 'yauzl';
import { checkImage } from '../assets/image-check.ts';
import { checkVideoFile } from '../assets/video-check.ts';
import { OrdError } from '../errors.ts';

/** A profile read from a file, and the version it was in. */
export interface ReadProfile {
  profile: Profile;
  /** The format version of the file (older versions are migrated). */
  fileVersion: number;
}

/**
 * Where a reader wants each packed file of `profile` (read and checked by then) written as it is
 * read (a file it names, which must not exist yet); null to only check it.
 */
export type AssetTarget = (asset: ProfileAsset, profile: Profile) => string | null;

/** Why a file is refused; the message names no path. */
function refused(problem: string, cause?: unknown): OrdError {
  return new OrdError('INVALID_ARCHIVE', `This is not a usable style profile: ${problem}.`, cause);
}

const utf8Strict = new TextDecoder('utf-8', { fatal: true });

/** The kind of an entry by its name and the file mode its Unix attributes give. */
function entryKind(name: string, externalAttributes: number): ArchiveEntry['kind'] {
  const mode = (externalAttributes >>> 16) & 0o170000;
  if (mode === 0o120000) return 'symlink';
  if (name.endsWith('/') || name.endsWith('\\') || mode === 0o040000) return 'directory';
  if (mode !== 0 && mode !== 0o100000) return 'other';
  return 'file';
}

function openZip(file: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(
      file,
      // Raw names, checked here; data whose length differs from its header fails the read.
      { lazyEntries: true, autoClose: false, decodeStrings: false, validateEntrySizes: true },
      (error, zip) => (error ? reject(error) : resolve(zip)),
    );
  });
}

/** Every entry of `zip`'s directory, stopping (with an error) past `limit` entries. */
function listEntries(zip: yauzl.ZipFile, limit: number): Promise<yauzl.Entry[]> {
  return new Promise((resolve, reject) => {
    const entries: yauzl.Entry[] = [];
    zip.on('error', reject);
    zip.on('end', () => resolve(entries));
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

function entryStream(zip: yauzl.ZipFile, entry: yauzl.Entry): Promise<NodeJS.ReadableStream> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => (error ? reject(error) : resolve(stream)));
  });
}

/** What streaming an entry gave: its length, SHA-256 and first bytes. */
interface Streamed {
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
async function streamEntry(
  zip: yauzl.ZipFile,
  entry: yauzl.Entry,
  limit: number,
  sink: FileHandle | null,
  keep: Buffer[] | null = null,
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

/** A file of its own in a new folder of the system's temporary folder, and its removal. */
async function scratchFile(): Promise<{ file: string; remove: () => Promise<void> }> {
  const folder = await mkdtemp(path.join(tmpdir(), 'ord-profile-'));
  return {
    file: path.join(folder, 'video'),
    remove: () => rm(folder, { recursive: true, force: true }),
  };
}

/** The format version `json` claims, before it is migrated (0 when it claims none). */
function claimedVersion(json: string): number {
  try {
    const value: unknown = JSON.parse(json);
    const version = (value as { version?: unknown } | null)?.version;
    return typeof version === 'number' && Number.isInteger(version) ? version : 0;
  } catch {
    return 0;
  }
}

/** Throws NOT_FOUND when `file` is not a file. */
async function existingFile(file: string): Promise<void> {
  let isFile = false;
  try {
    isFile = (await stat(file)).isFile();
  } catch (error) {
    throw new OrdError('NOT_FOUND', 'That style profile file was not found.', error);
  }
  if (!isFile) throw new OrdError('NOT_FOUND', 'That style profile file was not found.');
}

/**
 * Reads and checks the `.ordprofile` file `file`: NOT_FOUND when there is no such file,
 * INVALID_ARCHIVE when it is not a valid profile. Each packed file is written where `target`
 * says, if anywhere; on a failure, the files written are the caller's to remove.
 */
export async function readProfileArchive(file: string, target?: AssetTarget): Promise<ReadProfile> {
  await existingFile(file);
  let zip: yauzl.ZipFile;
  try {
    zip = await openZip(file);
  } catch (error) {
    throw refused('it is not a zip archive', error);
  }
  try {
    const raw = await listEntries(zip, 1 + MAX_ASSETS);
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
    const problem = archiveProblem(entries);
    if (problem !== null) throw refused(problem);
    const chunks: Buffer[] = [];
    const json = await streamEntry(
      zip,
      byName.get(PROFILE_JSON_NAME)!,
      PROFILE_LIMITS.jsonBytes,
      null,
      chunks,
    );
    let text: string;
    try {
      text = utf8Strict.decode(Buffer.concat(chunks, json.length));
    } catch {
      throw refused(`${PROFILE_JSON_NAME} is not UTF-8 text`);
    }
    const read = readProfileJson(text);
    if ('error' in read) throw refused(shownName(read.error.replace(/\.$/, '')));
    const { profile } = read;
    const mismatch = archiveAssetsProblem(profile, entries);
    if (mismatch !== null) throw refused(mismatch);
    let total = json.length;
    for (const asset of profile.assets) {
      const name = assetEntryName(asset);
      const video = (VIDEO_TYPES as readonly string[]).includes(asset.type);
      // A video is checked in a file (the place it is written to, or one of its own that is
      // removed after), read a part at a time; a picture in memory.
      const place = target?.(asset, profile) ?? null;
      const scratch = video && place === null ? await scratchFile() : null;
      const written = place ?? scratch?.file ?? null;
      try {
        const sink = written === null ? null : await open(written, 'wx');
        const kept: Buffer[] | null = video ? null : [];
        const limit = video ? VIDEO_LIMITS.bytes : IMAGE_LIMITS.bytes;
        let streamed: Streamed;
        try {
          streamed = await streamEntry(
            zip,
            byName.get(name)!,
            Math.min(PROFILE_LIMITS.assetBytes, asset.bytes, limit),
            sink,
            kept,
          );
        } finally {
          await sink?.close();
        }
        const shown = shownName(asset.name);
        total += streamed.length;
        if (total > PROFILE_LIMITS.totalBytes) {
          throw refused('its files are larger than they may be');
        }
        if (streamed.length !== asset.bytes) {
          throw refused(`the file ${shown} is not the size listed`);
        }
        if (streamed.sha256 !== assetEntryHash(name)) {
          throw refused(`the file ${shown} is not the file its name says`);
        }
        if (assetTypeOfBytes(streamed.head) !== asset.type) {
          throw refused(`the file ${shown} is not a ${asset.type} file`);
        }
        try {
          if (video) checkVideoFile(written!);
          else await checkImage(Buffer.concat(kept!, streamed.length));
        } catch (error) {
          if (!(error instanceof OrdError)) throw error;
          throw refused(`the file ${shown} cannot be used (${error.message.replace(/\.$/, '')})`);
        }
      } finally {
        await scratch?.remove();
      }
    }
    return { profile, fileVersion: claimedVersion(text) };
  } catch (error) {
    if (error instanceof OrdError) throw error;
    throw refused('it is damaged', error);
  } finally {
    zip.close();
  }
}

/** The SHA-256 of the whole file `file`, streamed; NOT_FOUND when there is no such file. */
export async function fileSha256(file: string): Promise<string> {
  await existingFile(file);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file) as AsyncIterable<Buffer>) hash.update(chunk);
  return hash.digest('hex');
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

/** Writes a zip archive to `handle`, entry by entry (no Zip64: a profile is at most ~1 GB). */
class ZipStream {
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

  /** Adds `data` deflated (small data, in memory). */
  async addDeflated(name: string, data: Uint8Array): Promise<void> {
    const packed = zlib.deflateRawSync(data);
    const entry = {
      name: Buffer.from(name, 'utf-8'),
      flags: UTF8_FLAG,
      method: 8,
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

  /** Writes the central directory. */
  async finish(): Promise<void> {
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
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(this.#written.length, 8);
    end.writeUInt16LE(this.#written.length, 10);
    end.writeUInt32LE(this.#offset - start, 12);
    end.writeUInt32LE(start, 16);
    await this.#write(end);
  }
}

/**
 * Writes `profile` and the files it packs (`source` names each one's file) as the `.ordprofile`
 * file `file`: streamed to a temporary file beside it, which then takes its place; nothing is left
 * behind on a failure. NOT_FOUND when a file it packs is missing.
 */
export async function writeProfileArchive(
  file: string,
  profile: Readonly<Profile>,
  source: (asset: ProfileAsset) => string,
): Promise<void> {
  const target = path.resolve(file);
  const temporary = `${target}.ord-tmp-${randomBytes(6).toString('hex')}`;
  const handle = await open(temporary, 'wx');
  try {
    const zip = new ZipStream(handle);
    await zip.addDeflated(
      PROFILE_JSON_NAME,
      Buffer.from(`${JSON.stringify(profile, null, 2)}\n`, 'utf-8'),
    );
    for (const asset of profile.assets) {
      try {
        await zip.addStoredFile(assetEntryName(asset), source(asset));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        throw new OrdError(
          'NOT_FOUND',
          `The file ${shownName(asset.name)} is not in the library.`,
          error,
        );
      }
    }
    await zip.finish();
    await handle.close();
    await rename(temporary, target);
  } catch (error) {
    await handle.close().catch(() => {});
    await rm(temporary, { force: true });
    throw error;
  }
}
