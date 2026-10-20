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
import { randomBytes } from 'node:crypto';
import { mkdir, open, readdir, realpath, rename, rm, stat } from 'node:fs/promises';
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
  /** Where the copy is made (`<cacheDir>/snapshot-<random>.realm`); must not overlap `lazerDir`. */
  cacheDir: string;
  /** Copies to make before giving up as busy (3). */
  attempts?: number;
  /** The wait between them (1 s). */
  retryDelayMs?: number;
  signal?: AbortSignal;
  /** The copy itself; replaced in tests to simulate lazer writing during the copy. */
  copy?: (source: string, destination: string, signal?: AbortSignal) => Promise<void>;
  /** Receives notes about files that could not be removed. */
  log?: (message: string) => void;
}

/**
 * The start of the names of the copies and of the files Realm makes next to them, in the cache
 * folder. Each copy gets a name of its own (`snapshot-<random>.realm`): on Windows a copy the
 * helper still holds open (after a cancel, say) can be neither replaced nor removed, and must
 * not keep the next copy from being made.
 */
export const SNAPSHOT_PREFIX = 'snapshot-';

/** Errors that mean the file is held by another program for the moment. */
const BUSY_CODES = new Set(['EBUSY', 'EPERM', 'EACCES']);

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
 * Whether file names are compared without case by default on `platform`, for a folder at
 * `folder`: Windows and macOS, and Windows drives mounted under /mnt/<letter> in WSL (drvfs).
 * Used when probing the folder itself says nothing.
 */
export function defaultCaseInsensitive(platform: NodeJS.Platform, folder: string): boolean {
  if (platform === 'win32' || platform === 'darwin') return true;
  return platform === 'linux' && /^\/mnt\/[a-z](\/|$)/i.test(folder);
}

/**
 * Whether the file system holding `folder` (an existing, real path) ignores case: the same path
 * with the case of its last name's letters flipped names the same file. Falls back to
 * `defaultCaseInsensitive` when the name has no letters or the probe fails otherwise.
 */
async function caseInsensitiveAt(folder: string): Promise<boolean> {
  const name = path.basename(folder);
  const chars = [...name];
  const flippedChars = chars.map((c) =>
    c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase(),
  );
  const flipped = flippedChars.join('');
  // A name without letters says nothing, and one whose letters change length when flipped
  // ("ß" → "SS") cannot be compared name for name: assume the platform's usual behaviour,
  // which errs towards ignoring case (refusing more folders, never fewer).
  const comparable = flippedChars.every((c, i) => c.length === chars[i]!.length);
  if (flipped === name || !comparable) return defaultCaseInsensitive(process.platform, folder);
  try {
    const [real, other] = await Promise.all([
      stat(folder),
      stat(path.join(path.dirname(folder), flipped)),
    ]);
    return real.dev === other.dev && real.ino === other.ino;
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return false;
    return defaultCaseInsensitive(process.platform, folder);
  }
}

/** The real path of `target`, following links in the part of it that exists. */
async function realPathOf(target: string): Promise<string> {
  const missing: string[] = [];
  let existing = path.resolve(target);
  for (;;) {
    try {
      return path.join(await realpath(existing), ...missing.reverse());
    } catch (error) {
      const parent = path.dirname(existing);
      if (errorCode(error) !== 'ENOENT' || parent === existing) throw error;
      missing.push(path.basename(existing));
      existing = parent;
    }
  }
}

/**
 * Whether the absolute paths `a` and `b` name the same folder or one lies inside the other.
 * A name that merely starts with ".." (a folder called "..cache") is inside; a path on another
 * drive is not.
 */
export function foldersOverlap(
  a: string,
  b: string,
  caseInsensitive: boolean,
  paths: path.PlatformPath = path,
): boolean {
  const norm = (p: string) => (caseInsensitive ? p.toLowerCase() : p);
  const inside = (child: string, parent: string) => {
    const relative = paths.relative(norm(parent), norm(child));
    if (relative === '') return true;
    if (paths.isAbsolute(relative)) return false; // another drive
    return relative !== '..' && !relative.startsWith(`..${paths.sep}`);
  };
  return inside(a, b) || inside(b, a);
}

/**
 * Copies `<lazerDir>/client.realm` to a new `<cacheDir>/snapshot-<random>.realm` and returns
 * its path, or why it could not. lazer's file is only ever read. Throws when the two folders
 * overlap (compared by their real paths), before anything is created: the cache must never be
 * inside lazer's folder, nor lazer's folder inside the cache, which is cleaned.
 *
 * One reader per cache folder: calls on the same `cacheDir` must not run at the same time (each
 * removes the copies it finds there). The caller serialises them.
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
      if (code !== undefined && BUSY_CODES.has(code)) continue;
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
      if (sameState(before, after) && sameState(before, copied)) {
        await rename(temp, target);
        const fingerprint = `${before.head.toString('hex')}:${before.size}`;
        return { status: 'ok', path: target, fileFormat: header.fileFormat, fingerprint };
      }
    } catch (error) {
      const code = errorCode(error);
      if (options.signal?.aborted || code === undefined || !BUSY_CODES.has(code)) {
        await removeSnapshots(options.cacheDir, options.log);
        throw error;
      }
    }
    await removeSnapshots(options.cacheDir, options.log);
  }
  return { status: 'busy' };
}
