// Copies osu!lazer's `client.realm` into the cache: Realm must never open lazer's file (a read-only
// open is not coordinated with lazer; a normal one writes lock files beside it and may upgrade it).
import { createReadStream, createWriteStream } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { mkdir, open, readdir, realpath, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { isLockError } from '../../fs/file-locks.ts';
import { caseInsensitiveAt, foldersOverlap, realPathOf } from '../folder-overlap.ts';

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
  | {
      status: 'ok';
      path: string;
      fileFormat: number;
      /**
       * The source's header and size when it was copied: two copies with the same fingerprint
       * were taken from the same unchanged file.
       */
      fingerprint: string;
    }
  | { status: 'notFound' }
  | { status: 'notRealm' }
  /** Written by a newer Realm than the helper reads (lazer moved to a newer Realm). */
  | { status: 'formatNewer'; fileFormat: number }
  /** The file kept changing while it was copied, or could not be read (locked). */
  | { status: 'busy' };

export interface SnapshotOptions {
  /** lazer's data folder (the one holding `client.realm` and `files/`). Only read. */
  lazerDir: string;
  /** Where the copy is made (`<cacheDir>/snapshot-<random>.realm`); must not overlap `lazerDir`. */
  cacheDir: string;
  /** Copies to make before giving up as busy (3). */
  attempts?: number;
  /** The wait between them (1 s). */
  retryDelayMs?: number;
  signal?: AbortSignal;
  copy?: (source: string, destination: string, signal?: AbortSignal) => Promise<void>;
  log?: (message: string) => void;
}

/**
 * The start of the names of the copies and of the files Realm makes next to them. Each copy gets a
 * name of its own: on Windows a copy the helper still holds open (after a cancel, say) can be
 * neither replaced nor removed, and must not keep the next copy from being made.
 */
const SNAPSHOT_PREFIX = 'snapshot-';

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException).code;
}

/**
 * Removes the copies and the files made next to them from the cache folder. Best effort: what
 * cannot be removed now (still open on Windows) is logged and removed next time.
 */
export async function removeSnapshots(
  cacheDir: string,
  log: (message: string) => void = () => {},
): Promise<void> {
  const entries = await readdir(cacheDir).catch(() => []);
  for (const name of entries.filter((entry) => entry.startsWith(SNAPSHOT_PREFIX))) {
    try {
      await rm(path.join(cacheDir, name), { recursive: true, force: true });
    } catch (error) {
      log(`Could not remove ${name} from the lazer cache: ${String(error)}`);
    }
  }
}

/**
 * Copies `<lazerDir>/client.realm` to a new `<cacheDir>/snapshot-<random>.realm`, or says why it
 * could not. Throws before creating anything when the two folders overlap (by their real paths).
 * Calls on one `cacheDir` must not overlap (each removes the copies it finds): the caller waits.
 */
export async function snapshotLazerRealm(options: SnapshotOptions): Promise<RealmSnapshot> {
  let lazerReal: string;
  try {
    lazerReal = await realpath(options.lazerDir);
  } catch (error) {
    const code = errorCode(error);
    if (code === 'ENOENT' || code === 'ENOTDIR') return { status: 'notFound' };
    throw error;
  }
  const caseInsensitive = await caseInsensitiveAt(lazerReal);
  if (foldersOverlap(lazerReal, await realPathOf(options.cacheDir), caseInsensitive)) {
    throw new Error('The lazer cache folder and the lazer data folder must not overlap');
  }
  const source = path.join(options.lazerDir, 'client.realm');
  const id = randomBytes(6).toString('hex');
  const temp = path.join(options.cacheDir, `${SNAPSHOT_PREFIX}${id}.tmp`);
  const target = path.join(options.cacheDir, `${SNAPSHOT_PREFIX}${id}.realm`);
  const attempts = options.attempts ?? 3;
  const copy = options.copy ?? streamCopy;
  await mkdir(options.cacheDir, { recursive: true });
  // Copies left by earlier reads that could not be removed then.
  await removeSnapshots(options.cacheDir, options.log);

  for (let attempt = 1; attempt <= attempts; attempt++) {
    options.signal?.throwIfAborted();
    if (attempt > 1)
      await sleep(options.retryDelayMs ?? 1000, undefined, { signal: options.signal });
    let before: FileState;
    try {
      before = await readState(source);
    } catch (error) {
      const code = errorCode(error);
      if (code === 'ENOENT' || code === 'ENOTDIR') return { status: 'notFound' };
      if (isLockError(error)) continue;
      throw error;
    }
    // Shorter than a header (an empty file lazer is creating, for example): not yet readable.
    if (before.size < HEADER_SIZE) continue;
    const header = parseRealmHeader(before.head);
    if (header === null) return { status: 'notRealm' };
    if (header.fileFormat > SUPPORTED_REALM_FILE_FORMAT) {
      return { status: 'formatNewer', fileFormat: header.fileFormat };
    }
    try {
      await copy(source, temp, options.signal);
      const after = await readState(source);
      const copied = await readState(temp);
      // lazer may commit during the copy, and Realm switches versions by rewriting the header: a
      // header or size that changed means the copy may mix versions. Opening it is the final check.
      if (sameState(before, after) && sameState(before, copied)) {
        await rename(temp, target);
        const fingerprint = `${before.head.toString('hex')}:${before.size}`;
        return { status: 'ok', path: target, fileFormat: header.fileFormat, fingerprint };
      }
    } catch (error) {
      if (options.signal?.aborted || !isLockError(error)) {
        await removeSnapshots(options.cacheDir, options.log);
        throw error;
      }
    }
    await removeSnapshots(options.cacheDir, options.log);
  }
  return { status: 'busy' };
}
