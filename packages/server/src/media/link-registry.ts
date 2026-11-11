/**
 * Files the library points to instead of holding a copy of, and what it records about the files
 * it holds, in `media.json` beside `names.json`.
 *
 * A linked file is named by a key made when it is linked (`link-` and 32 hex digits), not by its
 * content: hashing a recording of ten gigabytes takes a minute, and the key stays when the file is
 * relinked or its change is accepted, so no project has to change. The registration keeps the real
 * path, the size and modification time, and a fingerprint (SHA-256 of the first and of the last
 * 4 MiB). The state of the file is `ok` when its size and time are the ones registered; when they
 * differ the fingerprint is read: the same fingerprint (the file was copied away and back) is
 * `ok` again, a different one is `changed`; a file that cannot be found is `offline`.
 *
 * READ ONLY: nothing here ever writes, renames, touches or deletes the original. It is opened
 * only for reading (`r`); removing a link removes its registration and the caches made for it, never the
 * file. A unit test calls every method that removes or cleans up on a linked file and checks that
 * its bytes and modification time are unchanged.
 */

import { createHash, randomBytes } from 'node:crypto';
import { realpath as realpathCallback } from 'node:fs';
import { mkdir, open, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { LINK_KEY, SHA256_HEX } from '@ord/core';
import type { AssetType, LinkState, SoundChoice } from '@ord/core';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { isRecord } from '../fs/json-guards.ts';
import { OrdError } from '../errors.ts';

const FORMAT = 'osu-replay-director/media';
const VERSION = 1;
/** The file of the registry in the asset folder. */
export const MEDIA_FILE = 'media.json';
/** How much of each end of a file its fingerprint reads, bytes. */
const FINGERPRINT_BYTES = 4 * 1024 * 1024;
/** A file changed this recently is taken as still being written, ms. */
const STILL_WRITING_MS = 5000;
/** How long a state is kept before the file is looked at again, ms. */
const STATE_TTL_MS = 2000;

/** The path of a file with every symbolic link resolved, as the system spells it (the case and short names of Windows too). */
export const realpathNative = promisify(realpathCallback.native);

/** What the registry records of a file held in the library: where it came from. */
export interface FileRecord {
  /** The name the original had, e.g. `IMG_4821.MOV`. */
  origin: string;
  /** What a conversion made it from (`HEVC HDR MOV → H.264 SDR MP4`); null for a file kept as it was. */
  converted: string | null;
  /** The sound tracks chosen when it was imported. */
  sounds: SoundChoice;
  /** For a converted file: what it was converted from and how, so that the same import again is not converted again. */
  source: { bytes: number; head: string; tail: string; options: string } | null;
}

/** The fingerprint of a file's content: its size and the hashes of its two ends. */
export interface Fingerprint {
  bytes: number;
  head: string;
  tail: string;
}

/** A linked file as registered. */
export interface LinkRecord extends Fingerprint {
  /** The real path (symbolic links resolved) when it was linked or last relinked. */
  path: string;
  name: string;
  mtimeMs: number;
  type: AssetType;
  /** How long it plays, ms; null when the file does not say. */
  durationMs: number | null;
  linkedAt: string;
  sounds: SoundChoice;
  /** The SHA-256 of the copy "Copy into library" made; null while there is none. */
  copy: string | null;
}

interface RegistryData {
  files: Record<string, FileRecord>;
  links: Record<string, LinkRecord>;
}

/** What a look at a linked file found. */
export interface LinkLook {
  state: LinkState;
  /** A sentence for the user; null when `ok`. */
  note: string | null;
  /** Where the file was linked, for showing. */
  displayPath: string;
}

export interface LinkRegistryOptions {
  /** The asset folder (the library's, which can move). */
  folder(): string;
  /** The time now, ms since 1970 (tests pass their own). */
  now?: () => number;
  /** Called for the key of a link that was removed, changed or relinked: its caches (index, peaks) are no longer right. */
  forgetCaches?: (key: string) => Promise<void>;
}

/** The SHA-256 (hex) of `count` bytes of `handle` from `at`. */
async function hashRange(
  handle: Awaited<ReturnType<typeof open>>,
  at: number,
  count: number,
): Promise<string> {
  const hash = createHash('sha256');
  const buffer = new Uint8Array(1024 * 1024);
  let done = 0;
  while (done < count) {
    const { bytesRead } = await handle.read(
      buffer,
      0,
      Math.min(buffer.length, count - done),
      at + done,
    );
    if (bytesRead === 0) break;
    hash.update(buffer.subarray(0, bytesRead));
    done += bytesRead;
  }
  return hash.digest('hex');
}

/** The fingerprint of `file` (opened only for reading); NOT_FOUND when it cannot be read. */
export async function fingerprintOf(file: string): Promise<Fingerprint & { mtimeMs: number }> {
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(file, 'r');
  } catch (error) {
    throw new OrdError('NOT_FOUND', 'That file could not be read.', error);
  }
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new OrdError('NOT_FOUND', 'That is not a file.');
    const span = Math.min(FINGERPRINT_BYTES, info.size);
    return {
      bytes: info.size,
      mtimeMs: info.mtimeMs,
      head: await hashRange(handle, 0, span),
      tail: await hashRange(handle, info.size - span, span),
    };
  } finally {
    await handle.close();
  }
}

/** Whether two fingerprints are of the same content. */
export function sameFingerprint(a: Fingerprint, b: Fingerprint): boolean {
  return a.bytes === b.bytes && a.head === b.head && a.tail === b.tail;
}

/** Whether a file modified at `mtimeMs` is taken as still being written at `now`. */
export function isStillWriting(mtimeMs: number, now: number): boolean {
  return now - mtimeMs < STILL_WRITING_MS;
}

/** `2026-11-08 21:40`, in this computer's time. */
function timeText(ms: number): string {
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** `5.31 GB`: a size for people in powers of 1,024, with a second digit for the note of a changed file. */
function sizeNote(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(2)} ${units[unit]}`;
}

/** The drive letter a Windows path is on, as `E:`; null for any other path. */
function driveOf(file: string): string | null {
  const match = /^([A-Za-z]):[\\/]/.exec(file);
  return match === null ? null : `${match[1]!.toUpperCase()}:`;
}

function isFileRecord(value: unknown): value is FileRecord {
  return isRecord(value) && typeof value.origin === 'string' && isRecord(value.sounds);
}

function isLinkRecord(value: unknown): value is LinkRecord {
  return (
    isRecord(value) &&
    typeof value.path === 'string' &&
    typeof value.name === 'string' &&
    typeof value.bytes === 'number' &&
    typeof value.mtimeMs === 'number' &&
    typeof value.head === 'string' &&
    typeof value.tail === 'string' &&
    typeof value.type === 'string' &&
    isRecord(value.sounds)
  );
}

function parseRecords(text: string): RegistryData {
  const empty: RegistryData = { files: {}, links: {} };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return empty;
  }
  if (!isRecord(parsed) || parsed.format !== FORMAT || parsed.version !== VERSION) return empty;
  const data: RegistryData = { files: {}, links: {} };
  if (isRecord(parsed.files)) {
    for (const [key, value] of Object.entries(parsed.files)) {
      if (SHA256_HEX.test(key) && isFileRecord(value)) data.files[key] = value;
    }
  }
  if (isRecord(parsed.links)) {
    for (const [key, value] of Object.entries(parsed.links)) {
      if (LINK_KEY.test(key) && isLinkRecord(value)) data.links[key] = value;
    }
  }
  return data;
}

export class LinkRegistry {
  readonly #options: LinkRegistryOptions;
  /** Changes of the file, one after another. */
  #writes: Promise<unknown> = Promise.resolve();
  /** The states looked up lately, by key. */
  readonly #looks = new Map<string, { at: number; look: LinkLook }>();

  constructor(options: LinkRegistryOptions) {
    this.#options = options;
  }

  #now(): number {
    return this.#options.now?.() ?? Date.now();
  }

  #file(): string {
    return path.join(this.#options.folder(), MEDIA_FILE);
  }

  async #read(): Promise<RegistryData> {
    try {
      return parseRecords(await readFile(this.#file(), 'utf8'));
    } catch {
      return { files: {}, links: {} };
    }
  }

  /** Changes the registry as `change` says, one change at a time, and writes it. */
  #change<T>(change: (data: RegistryData) => T): Promise<T> {
    const next = this.#writes.then(async () => {
      const data = await this.#read();
      const result = change(data);
      await mkdir(this.#options.folder(), { recursive: true });
      await writeFileAtomic(
        this.#file(),
        `${JSON.stringify({ format: FORMAT, version: VERSION, files: data.files, links: data.links }, null, 2)}\n`,
      );
      return result;
    });
    this.#writes = next.catch(() => undefined);
    return next;
  }

  /** The record of the file held in the library `sha256`; null when there is none. */
  async fileRecord(sha256: string): Promise<FileRecord | null> {
    return (await this.#read()).files[sha256] ?? null;
  }

  /** Every file record, by hash. */
  async fileRecords(): Promise<ReadonlyMap<string, FileRecord>> {
    return new Map(Object.entries((await this.#read()).files));
  }

  /** Records where the file held in the library `sha256` came from (the first record is kept). */
  async recordFile(sha256: string, record: FileRecord): Promise<void> {
    await this.#change((data) => {
      data.files[sha256] ??= record;
    });
  }

  /** The file held in the library that was converted from the source and options `source` says; null when none was. */
  async convertedFrom(source: NonNullable<FileRecord['source']>): Promise<string | null> {
    const { files } = await this.#read();
    for (const [sha256, record] of Object.entries(files)) {
      const was = record.source;
      if (was !== null && was.options === source.options && sameFingerprint(was, source)) {
        return sha256;
      }
    }
    return null;
  }

  /** Every linked file, by key. */
  async links(): Promise<ReadonlyMap<string, LinkRecord>> {
    return new Map(Object.entries((await this.#read()).links));
  }

  /** The registration of the linked file `key`; null when it is not registered on this computer. */
  async link(key: string): Promise<LinkRecord | null> {
    return (await this.#read()).links[key] ?? null;
  }

  /**
   * The key of the linked file at `real` with the content `print`, when the library has linked
   * that same file before; null otherwise.
   */
  async existingLink(real: string, print: Fingerprint): Promise<string | null> {
    const { links } = await this.#read();
    for (const [key, record] of Object.entries(links)) {
      if (record.path === real && sameFingerprint(record, print)) return key;
    }
    return null;
  }

  /**
   * Registers the file `file` as linked: its real path, size, time and fingerprint, read only.
   * IN_USE (the file is still being written) when it changed in the last seconds; the key of
   * the registration, which is the existing one when the same file at the same path was linked.
   */
  async add(
    file: string,
    details: { type: AssetType; durationMs: number | null; sounds: SoundChoice },
  ): Promise<{ key: string; existing: boolean }> {
    let real: string;
    try {
      real = await realpathNative(file);
    } catch (error) {
      throw new OrdError('NOT_FOUND', 'That file could not be read.', error);
    }
    const print = await fingerprintOf(real);
    if (isStillWriting(print.mtimeMs, this.#now())) {
      throw new OrdError('IN_USE', 'This file is still being written.');
    }
    const existing = await this.existingLink(real, print);
    if (existing !== null) return { key: existing, existing: true };
    const key = `link-${randomBytes(16).toString('hex')}`;
    const record: LinkRecord = {
      path: real,
      name: path.basename(real),
      bytes: print.bytes,
      mtimeMs: print.mtimeMs,
      head: print.head,
      tail: print.tail,
      type: details.type,
      durationMs: details.durationMs,
      linkedAt: new Date(this.#now()).toISOString(),
      sounds: details.sounds,
      copy: null,
    };
    await this.#change((data) => {
      data.links[key] = record;
    });
    return { key, existing: false };
  }

  /** Removes the registration of `key` (and the caches made for it); the original is not touched. */
  async remove(key: string): Promise<void> {
    await this.#change((data) => {
      delete data.links[key];
    });
    this.#looks.delete(key);
    await this.#options.forgetCaches?.(key);
  }

  /** Notes that `copy` (the SHA-256 of a file the library holds) is a copy of the linked file `key`. */
  async setCopy(key: string, copy: string): Promise<void> {
    await this.#change((data) => {
      const record = data.links[key];
      if (record !== undefined) record.copy = copy;
    });
    this.#looks.delete(key);
  }

  /**
   * Registers the file now at the registered path as the linked file `key` again (the change is
   * accepted); `details` are what the new content is (its kind and length).
   */
  async acceptChange(
    key: string,
    details: { type: AssetType; durationMs: number | null },
  ): Promise<void> {
    const record = await this.link(key);
    if (record === null) throw new OrdError('NOT_FOUND', 'That file is not linked.');
    const print = await fingerprintOf(record.path);
    await this.#change((data) => {
      const target = data.links[key];
      if (target === undefined) return;
      Object.assign(target, {
        bytes: print.bytes,
        mtimeMs: print.mtimeMs,
        head: print.head,
        tail: print.tail,
        type: details.type,
        durationMs: details.durationMs,
        copy: null,
      });
    });
    this.#looks.delete(key);
    await this.#options.forgetCaches?.(key);
  }

  /** Points the linked file `key` at `file` (another file, or the same one somewhere else). */
  async relink(
    key: string,
    file: string,
    details: { type: AssetType; durationMs: number | null },
  ): Promise<void> {
    if ((await this.link(key)) === null)
      throw new OrdError('NOT_FOUND', 'That file is not linked.');
    let real: string;
    try {
      real = await realpathNative(file);
    } catch (error) {
      throw new OrdError('NOT_FOUND', 'That file could not be read.', error);
    }
    const print = await fingerprintOf(real);
    await this.#change((data) => {
      const target = data.links[key];
      if (target === undefined) return;
      Object.assign(target, {
        path: real,
        name: path.basename(real),
        bytes: print.bytes,
        mtimeMs: print.mtimeMs,
        head: print.head,
        tail: print.tail,
        type: details.type,
        durationMs: details.durationMs,
        copy: null,
      });
    });
    this.#looks.delete(key);
    await this.#options.forgetCaches?.(key);
  }

  /** Updates the modification time registered for `key` (the file was copied away and back: the same content). */
  async #touch(key: string, mtimeMs: number): Promise<void> {
    await this.#change((data) => {
      const target = data.links[key];
      if (target !== undefined) target.mtimeMs = mtimeMs;
    });
  }

  /**
   * How the linked file `key` is now, found by `stat` and, when its size or time differ from the
   * registered, by its fingerprint; kept for two seconds, since a page reads many ranges of a
   * file in a row.
   */
  async look(key: string): Promise<LinkLook> {
    const now = this.#now();
    const kept = this.#looks.get(key);
    if (kept !== undefined && now - kept.at < STATE_TTL_MS) return kept.look;
    const look = await this.#lookAt(key);
    this.#looks.set(key, { at: now, look });
    return look;
  }

  async #lookAt(key: string): Promise<LinkLook> {
    const record = await this.link(key);
    if (record === null) {
      return {
        state: 'offline',
        note: 'This file is not linked on this computer.',
        displayPath: '',
      };
    }
    const where = record.path;
    let info: Awaited<ReturnType<typeof stat>>;
    try {
      info = await stat(where);
      if (!info.isFile()) throw new Error('not a file');
    } catch {
      const drive = driveOf(where);
      let driveThere = true;
      if (drive !== null)
        driveThere = await stat(`${drive}\\`).then(
          () => true,
          () => false,
        );
      return {
        state: 'offline',
        note:
          drive !== null && !driveThere
            ? `${drive} is not connected.`
            : 'The original is not where it was linked.',
        displayPath: where,
      };
    }
    if (info.size === record.bytes && info.mtimeMs === record.mtimeMs) {
      return { state: 'ok', note: null, displayPath: where };
    }
    if (info.size === record.bytes) {
      let print: Fingerprint;
      try {
        print = await fingerprintOf(where);
      } catch {
        return { state: 'offline', note: 'The original could not be read.', displayPath: where };
      }
      if (sameFingerprint(print, record)) {
        // The same content under another time (copied away and back): ok, and remembered.
        await this.#touch(key, info.mtimeMs);
        return { state: 'ok', note: null, displayPath: where };
      }
    }
    return {
      state: 'changed',
      note: `Was ${sizeNote(record.bytes)} when linked, is ${sizeNote(info.size)} now (modified ${timeText(info.mtimeMs)}). Clips may now show other frames.`,
      displayPath: where,
    };
  }

  /**
   * The file to read for the linked file `key`: the library's copy when it has one, else the
   * original when it is `ok`; otherwise why not (offline, or changed and not yet accepted).
   */
  async resolve(
    key: string,
    copyPath: (sha256: string, type: AssetType) => Promise<string | null>,
  ): Promise<{ ok: true; file: string } | { ok: false; state: 'offline' | 'changed' }> {
    const record = await this.link(key);
    if (record === null) return { ok: false, state: 'offline' };
    if (record.copy !== null) {
      const copy = await copyPath(record.copy, record.type);
      if (copy !== null) return { ok: true, file: copy };
    }
    const look = await this.look(key);
    if (look.state === 'ok') return { ok: true, file: record.path };
    return { ok: false, state: look.state };
  }

  /** Forgets the registrations nothing uses: the keys of `unused` (a link key not listed is never removed). */
  async removeUnused(unused: readonly string[]): Promise<number> {
    const present = new Set(Object.keys((await this.#read()).links));
    const gone = unused.filter((key) => present.has(key));
    if (gone.length === 0) return 0;
    await this.#change((data) => {
      for (const key of gone) delete data.links[key];
    });
    for (const key of gone) {
      this.#looks.delete(key);
      await this.#options.forgetCaches?.(key);
    }
    return gone.length;
  }

  /** Forgets the records of files the library no longer holds. */
  async forgetFiles(gone: readonly string[]): Promise<void> {
    if (gone.length === 0) return;
    await this.#change((data) => {
      for (const sha256 of gone) delete data.files[sha256];
    });
  }
}
