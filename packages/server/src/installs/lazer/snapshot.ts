/**
 * Copies osu!lazer's database (`client.realm`) into the cache, so that the helper reads a copy
 * and lazer's own file is never opened by Realm (a read-only open does not take part in Realm's
 * coordination between processes, so lazer writing the file would endanger the reader; a
 * normal open would write lock files into lazer's folder and could upgrade its file).
 *
 * lazer may commit a write while the file is copied. Realm switches between versions by
 * rewriting the header, so the header and the size are compared before and after the copy;
 * a difference means the copy may mix versions and it is taken again. Opening the copy is the
 * final check (see `read-realm.ts`).
 */
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { setTimeout as sleep } from 'node:timers/promises';

/** The Realm file format of the helper's Realm (Realm .NET 20.1.0, the one lazer uses). */
export const SUPPORTED_REALM_FILE_FORMAT = 24;

const HEADER_SIZE = 24;
const MNEMONIC = 'T-DB';

/**
 * The header of a Realm file: two top refs (8 bytes each, little-endian), the mnemonic "T-DB",
 * the file format version for each top ref, a reserved byte, and flags whose lowest bit selects
 * the current top ref (realm-core's `alloc_slab.hpp`, Apache-2.0).
 */
export interface RealmHeader {
  topRefs: readonly [bigint, bigint];
  /** The file format of the current top ref. */
  fileFormat: number;
  flags: number;
}

/** Parses a Realm file header; null when the bytes are not one. */
export function parseRealmHeader(bytes: Uint8Array): RealmHeader | null {
  if (bytes.length < HEADER_SIZE) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, HEADER_SIZE);
  const mnemonic = String.fromCharCode(...bytes.subarray(16, 20));
  if (mnemonic !== MNEMONIC) return null;
  const flags = view.getUint8(23);
  return {
    topRefs: [view.getBigUint64(0, true), view.getBigUint64(8, true)],
    fileFormat: view.getUint8(20 + (flags & 1)),
    flags,
  };
}

interface FileState {
  /** The first bytes of the file (the header, when it is a Realm file). */
  head: Buffer;
  size: number;
}

async function readState(file: string): Promise<FileState> {
  const handle = await open(file, 'r');
  try {
    const head = Buffer.alloc(HEADER_SIZE);
    const { bytesRead } = await handle.read(head, 0, HEADER_SIZE, 0);
    const { size } = await handle.stat();
    return { head: head.subarray(0, bytesRead), size };
  } finally {
    await handle.close();
  }
}

function sameState(a: FileState, b: FileState): boolean {
  return a.size === b.size && a.head.equals(b.head);
}

/**
 * Copies with streams rather than `fs.copyFile`: Node opens files on Windows with sharing that
 * lets lazer go on reading and writing, while how the system copy call shares a file that is
 * being written is not documented.
 */
async function streamCopy(
  source: string,
  destination: string,
  signal?: AbortSignal,
): Promise<void> {
  const options = signal ? { signal } : {};
  await pipeline(createReadStream(source), createWriteStream(destination), options);
}

export type RealmSnapshot =
  | { status: 'ok'; path: string; fileFormat: number }
  /** There is no `client.realm`. */
  | { status: 'notFound' }
  /** The file is not a Realm database. */
  | { status: 'notRealm' }
  /** Written by a newer Realm than the helper reads (lazer moved to a newer Realm). */
  | { status: 'formatNewer'; fileFormat: number }
  /** The file kept changing while it was copied, or could not be read (locked). */
  | { status: 'busy' };

export interface SnapshotOptions {
  /** lazer's data folder (the one holding `client.realm` and `files/`). Only read. */
  lazerDir: string;
  /** Where the copy is made; the result is `<cacheDir>/snapshot.realm`. */
  cacheDir: string;
  /** Copies to make before giving up as busy (3). */
  attempts?: number;
  /** The wait between them (1 s). */
  retryDelayMs?: number;
  signal?: AbortSignal;
  /** The copy itself; replaced in tests to simulate lazer writing during the copy. */
  copy?: (source: string, destination: string, signal?: AbortSignal) => Promise<void>;
}

/** The start of the names of the copy and of the files made next to it, in the cache folder. */
export const SNAPSHOT_PREFIX = 'snapshot.';
const SNAPSHOT_FILE = `${SNAPSHOT_PREFIX}realm`;
const SNAPSHOT_TEMP_FILE = `${SNAPSHOT_PREFIX}tmp.realm`;

/** Errors that mean the file is held by another program for the moment. */
const BUSY_CODES = new Set(['EBUSY', 'EPERM', 'EACCES']);

/**
 * Copies `<lazerDir>/client.realm` to `<cacheDir>/snapshot.realm` and returns its path, or why
 * it could not. lazer's file is only ever read.
 */
export async function snapshotLazerRealm(options: SnapshotOptions): Promise<RealmSnapshot> {
  const source = path.join(options.lazerDir, 'client.realm');
  const temp = path.join(options.cacheDir, SNAPSHOT_TEMP_FILE);
  const target = path.join(options.cacheDir, SNAPSHOT_FILE);
  const attempts = options.attempts ?? 3;
  const copy = options.copy ?? streamCopy;
  await mkdir(options.cacheDir, { recursive: true });

  for (let attempt = 1; attempt <= attempts; attempt++) {
    options.signal?.throwIfAborted();
    if (attempt > 1)
      await sleep(options.retryDelayMs ?? 1000, undefined, { signal: options.signal });
    let before: FileState;
    try {
      before = await readState(source);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') return { status: 'notFound' };
      if (code !== undefined && BUSY_CODES.has(code)) continue;
      throw error;
    }
    const header = parseRealmHeader(before.head);
    if (header === null) return { status: 'notRealm' };
    if (header.fileFormat > SUPPORTED_REALM_FILE_FORMAT) {
      return { status: 'formatNewer', fileFormat: header.fileFormat };
    }
    try {
      await copy(source, temp, options.signal);
      const after = await readState(source);
      const copied = await readState(temp);
      if (sameState(before, after) && sameState(before, copied)) {
        await rename(temp, target);
        return { status: 'ok', path: target, fileFormat: header.fileFormat };
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (options.signal?.aborted || code === undefined || !BUSY_CODES.has(code)) {
        await rm(temp, { force: true });
        throw error;
      }
    }
    await rm(temp, { force: true });
  }
  return { status: 'busy' };
}
