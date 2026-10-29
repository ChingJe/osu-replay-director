/**
 * Reading and writing `.ordprofile` files (zip archives of `profile.json` and the files a profile
 * packs, see core's `profile/archive.ts`).
 *
 * A file to read comes from anyone, so it is read strictly and only into memory: the directory is
 * checked before anything is unpacked (only `profile.json` and `assets/<sha256>.<ext>`, plain
 * files, no name twice, sizes and compression ratios within the limits), every entry is unpacked
 * counting the bytes it actually gives (an entry that gives more or fewer than its header claims
 * fails), `profile.json` is migrated and checked as a whole, and each packed file must be one the
 * profile lists, of the size listed, with the hash its name gives and the leading bytes of its
 * kind. Any problem refuses the whole file, and reading never writes anything.
 *
 * Writing makes the archive in memory (`profile.json` deflated, the packed files, which are
 * compressed already, stored) with fixed entry times, so that the same profile always gives the
 * same bytes, and replaces the target at once.
 */

import { createHash } from 'node:crypto';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  MAX_ASSETS,
  PROFILE_JSON_NAME,
  PROFILE_LIMITS,
  archiveAssetsProblem,
  archiveProblem,
  assetEntryHash,
  assetEntryName,
  assetTypeOfBytes,
  readProfileJson,
} from '@ord/core';
import type { ArchiveEntry, Profile } from '@ord/core';
import yauzl from 'yauzl';
import { writeFileAtomic } from '../atomic-write.ts';
import { OrdError } from '../errors.ts';

/** A profile read from a file, with the files it packs (by hash) and the version it was in. */
export interface ReadProfile {
  profile: Profile;
  files: ReadonlyMap<string, Uint8Array>;
  /** The format version of the file (older versions are migrated). */
  fileVersion: number;
}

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

/**
 * The unpacked bytes of `entry`, counted as they come: more than `limit` stops the read. (The
 * zip reader also fails an entry whose data differs from the size its header claims.)
 */
function readEntry(zip: yauzl.ZipFile, entry: yauzl.Entry, limit: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => {
      if (error) {
        reject(error);
        return;
      }
      const chunks: Buffer[] = [];
      let length = 0;
      stream.on('data', (chunk: Buffer) => {
        length += chunk.length;
        if (length > limit) {
          stream.destroy();
          reject(refused('a file in it is larger than it may be'));
          return;
        }
        chunks.push(chunk);
      });
      stream.on('error', reject);
      stream.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks, length))));
    });
  });
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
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

/** Reads and checks the `.ordprofile` file `file`; throws INVALID_ARCHIVE when it is not one. */
export async function readProfileArchive(file: string): Promise<ReadProfile> {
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
    const jsonBytes = await readEntry(
      zip,
      byName.get(PROFILE_JSON_NAME)!,
      PROFILE_LIMITS.jsonBytes,
    );
    let json: string;
    try {
      json = utf8Strict.decode(jsonBytes);
    } catch {
      throw refused(`${PROFILE_JSON_NAME} is not UTF-8 text`);
    }
    const read = readProfileJson(json);
    if ('error' in read) throw refused(read.error.replace(/\.$/, ''));
    const { profile } = read;
    const mismatch = archiveAssetsProblem(profile, entries);
    if (mismatch !== null) throw refused(mismatch);
    const files = new Map<string, Uint8Array>();
    let total = jsonBytes.length;
    for (const asset of profile.assets) {
      const name = assetEntryName(asset);
      const bytes = await readEntry(
        zip,
        byName.get(name)!,
        Math.min(PROFILE_LIMITS.assetBytes, asset.bytes),
      );
      total += bytes.length;
      if (total > PROFILE_LIMITS.totalBytes) throw refused('its files are larger than they may be');
      if (bytes.length !== asset.bytes)
        throw refused(`the file ${asset.name} is not the size listed`);
      if (sha256(bytes) !== assetEntryHash(name)) {
        throw refused(`the file ${asset.name} is not the file its name says`);
      }
      if (assetTypeOfBytes(bytes) !== asset.type) {
        throw refused(`the file ${asset.name} is not a ${asset.type} file`);
      }
      files.set(asset.sha256, bytes);
    }
    return { profile, files, fileVersion: claimedVersion(json) };
  } catch (error) {
    if (error instanceof OrdError) throw error;
    throw refused('it is damaged', error);
  } finally {
    zip.close();
  }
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

interface ZipItem {
  name: string;
  data: Uint8Array;
  deflate: boolean;
}

/** A zip archive of `items` (no Zip64: a profile is at most a little over 1 GB). */
function zipBytes(items: readonly ZipItem[]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const item of items) {
    const name = Buffer.from(item.name, 'utf-8');
    const crc = zlib.crc32(item.data);
    const payload = item.deflate ? zlib.deflateRawSync(item.data) : Buffer.from(item.data);
    const method = item.deflate ? 8 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(VERSION_NEEDED, 4);
    local.writeUInt16LE(UTF8_FLAG, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(DOS_DATE_TIME, 10);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(item.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    parts.push(local, name, payload);
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(VERSION_MADE_BY, 4);
    header.writeUInt16LE(VERSION_NEEDED, 6);
    header.writeUInt16LE(UTF8_FLAG, 8);
    header.writeUInt16LE(method, 10);
    header.writeUInt32LE(DOS_DATE_TIME, 12);
    header.writeUInt32LE(crc, 16);
    header.writeUInt32LE(payload.length, 20);
    header.writeUInt32LE(item.data.length, 24);
    header.writeUInt16LE(name.length, 28);
    header.writeUInt32LE(FILE_ATTRIBUTES, 38);
    header.writeUInt32LE(offset, 42);
    central.push(header, name);
    offset += local.length + name.length + payload.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(items.length, 8);
  end.writeUInt16LE(items.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

/**
 * Writes `profile` and the files it packs (`files`, by hash) as the `.ordprofile` file `file`.
 * Throws NOT_FOUND when a file it lists is missing from `files`.
 */
export async function writeProfileArchive(
  file: string,
  profile: Readonly<Profile>,
  files: ReadonlyMap<string, Uint8Array>,
): Promise<void> {
  const items: ZipItem[] = [
    {
      name: PROFILE_JSON_NAME,
      data: Buffer.from(`${JSON.stringify(profile, null, 2)}\n`, 'utf-8'),
      deflate: true,
    },
  ];
  for (const asset of profile.assets) {
    const data = files.get(asset.sha256);
    if (data === undefined) throw new OrdError('NOT_FOUND', `The file ${asset.name} is missing.`);
    items.push({ name: assetEntryName(asset), data, deflate: false });
  }
  await writeFileAtomic(path.resolve(file), zipBytes(items));
}
