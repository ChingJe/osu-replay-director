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
 * A `media.json` that is damaged is set aside by the next change (`media.json.damaged-<time>`), and
 * one of a newer version is never changed; while either is there, nothing is cleaned up (`list-health.ts`).
 *
 * READ ONLY: nothing here ever writes, renames, touches or deletes the original. It is opened
 * only for reading (`r`); removing a link removes its registration and the caches made for it, never the
 * file. A unit test calls every method that removes or cleans up on a linked file and checks that
 * its bytes and modification time are unchanged.
 */

import { createHash, randomBytes } from 'node:crypto';
import { realpath as realpathCallback } from 'node:fs';
import { mkdir, open, readFile, rename, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { LINK_KEY, SHA256_HEX, isLaterVersion, madeByNewer } from '@ord/core';
import type { AssetType, BeatmapVideoOrigin, LinkState, SoundChoice } from '@ord/core';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { sizeText } from './disk-space.ts';
import { isRecord } from '../fs/json-guards.ts';
import { isLink } from '../fs/reachable.ts';
import { OrdError } from '../errors.ts';
import { damagedIn, entriesToWrite, readFileEntry, readLinkEntry } from './list-records.ts';
import type { DamagedFields } from './list-records.ts';

export const MEDIA_FORMAT = 'osu-replay-director/media';
export const MEDIA_VERSION = 1;
/** The file of the registry in the asset folder. */
export const MEDIA_FILE = 'media.json';
/** How much of each end of a file its fingerprint reads, bytes. */
const FINGERPRINT_BYTES = 4 * 1024 * 1024;
/** A file changed this recently is taken as still being written, ms. */
const STILL_WRITING_MS = 5000;
/** How far ahead of the clock a modification time may be and still be taken for a file being written, ms. */
const CLOCK_SKEW_MS = 60_000;
/** How long a state is kept before the file is looked at again, ms. */
const STATE_TTL_MS = 2000;

/** The path of a file with every symbolic link resolved, as the system spells it (the case and short names of Windows too). */
const realpathNative = promisify(realpathCallback.native);

/** What the registry records of a file held in the library: where it came from. */
export interface FileRecord {
  /** The name the original had, e.g. `IMG_4821.MOV`. */
  origin: string;
  /** What a conversion made it from (`HEVC HDR MOV → H.264 SDR MP4`); null for a file kept as it was. */
  converted: string | null;
  /** The sound tracks chosen when it was imported; absent when the list does not tell. */
  sounds?: SoundChoice;
  /** For a converted file: what it was converted from and how, so that the same import again is not converted again. */
  source: { bytes: number; head: string; tail: string; options: string } | null;
  /** Set when the file is a beatmap's video (recorded when the file is first added; a later import does not change it). */
  beatmapVideo?: BeatmapVideoOrigin;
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
  /** Absent when the list does not tell. */
  sounds?: SoundChoice;
  /** The SHA-256 of the copy "Copy into library" made; null while there is none. */
  copy: string | null;
  /** The copy was in the library already (the same file copied before, perhaps used on its own): it is not the link's to hide or remove. */
  copyShared?: boolean;
  /** Whether the file has a picture (a Matroska file may be either). */
  video: boolean;
  /** Set when the file is a beatmap's video (recorded when the file is first added; a later import does not change it). */
  beatmapVideo?: BeatmapVideoOrigin;
}

interface RegistryData {
  files: Record<string, FileRecord>;
  links: Record<string, LinkRecord>;
  /** When (ms since the epoch) the library was first seen without the file of a hash it still holds a record of; see `sweepMissing`. */
  missingSince: Record<string, number>;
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
  refuseWrites?(): Promise<void>;
  /** The time now, ms since 1970 (tests pass their own). */
  now?: () => number;
  /** The path of a file as the system spells it (tests pass their own); {@link realpathNative} by default. */
  realpath?: (file: string) => Promise<string>;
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

/** The source a record keeps: the first, unless `b` is of the same original converted again where `a` was made the older way `replaces` names. */
function keptSource(a: FileRecord['source'], b: FileRecord['source'], replaces?: string) {
  if (a === null || b === null) return a ?? b;
  return a.options === replaces && sameFingerprint(a, b) ? b : a;
}

/** Whether a file modified at `mtimeMs` is taken as still being written at `now`. */
export function isStillWriting(mtimeMs: number, now: number): boolean {
  // A time a little ahead of the clock (the two read at once, a file system that rounds) is a file being
  // written; one far ahead (a wrong clock, a time zone) is not: it would be "still being written" for ever.
  const age = now - mtimeMs;
  return age > -CLOCK_SKEW_MS && age < STILL_WRITING_MS;
}

/** `2026-11-08 21:40`, in this computer's time. */
function timeText(ms: number): string {
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** The drive letter a Windows path is on, as `E:`; null for any other path. */
function driveOf(file: string): string | null {
  const match = /^([A-Za-z]):[\\/]/.exec(file);
  return match === null ? null : `${match[1]!.toUpperCase()}:`;
}

/** What `media.json` holds that this version cannot use: written again as it is. */
interface Unused {
  files: Record<string, unknown>;
  links: Record<string, unknown>;
  /** By the key of the entry. */
  damaged: Map<string, DamagedFields>;
  /** The fields of the file itself that this version does not know. */
  rest: Record<string, unknown>;
}

/** What was read of `media.json`: the records this version understands, and what it does not. */
interface Loaded {
  data: RegistryData;
  other: Unused;
  /**
   * Why the file is there but is not a registry of this version (`damaged`, `version-0`): what is
   * held here is empty, and the next change sets the file aside under a name that says why. Null
   * for a usable file or none.
   */
  asideReason: string | null;
  /** A newer version wrote it: what is held here is empty, and nothing is changed. */
  newer: boolean;
}

export const NEWER_LIST = madeByNewer('The list of media files');

/** The file cannot be read at all (not a missing one): it is neither read as an empty one nor written over. */
function unusable(why: string, cause?: unknown): OrdError {
  return new OrdError('INTERNAL', `The record of linked files cannot be used: ${why}.`, cause);
}

/**
 * Thrown for a file that is not a registry: not JSON at all (a write cut short, a damaged disk), or
 * without a version of one. It is set aside and started over.
 */
class NotThisRegistry extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(reason);
    this.reason = reason;
  }
}

function emptyLoaded(asideReason: string | null = null): Loaded {
  return {
    data: { files: {}, links: {}, missingSince: {} },
    other: { files: {}, links: {}, damaged: new Map(), rest: {} },
    asideReason,
    newer: false,
  };
}

function parseRecords(text: string): Loaded {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new NotThisRegistry('damaged');
  }
  if (!isRecord(parsed) || parsed.format !== MEDIA_FORMAT) throw new NotThisRegistry('damaged');
  if (isLaterVersion(parsed.version, MEDIA_VERSION)) {
    return { ...emptyLoaded(), newer: true };
  }
  if (parsed.version !== MEDIA_VERSION) {
    throw new NotThisRegistry(parsed.version === 0 ? 'version-0' : 'damaged');
  }
  // Read as none, they would be written over by the next change.
  if (!isRecord(parsed.files) || !isRecord(parsed.links)) throw new NotThisRegistry('damaged');
  const loaded = emptyLoaded();
  const { format: _format, version: _version, files, links, missingSince, ...rest } = parsed;
  loaded.other.rest = rest;
  for (const [key, value] of Object.entries(files)) {
    const entry = SHA256_HEX.test(key) ? readFileEntry(value) : null;
    if (entry === null) {
      loaded.other.files[key] = value;
      continue;
    }
    loaded.data.files[key] = entry.record;
    loaded.other.damaged.set(key, entry.damaged);
  }
  for (const [key, value] of Object.entries(links)) {
    const entry = LINK_KEY.test(key) ? readLinkEntry(value) : null;
    if (entry === null) {
      loaded.other.links[key] = value;
      continue;
    }
    loaded.data.links[key] = entry.record;
    loaded.other.damaged.set(key, entry.damaged);
  }
  // A stamp that is not a time is dropped: the file is then first seen missing again.
  if (isRecord(missingSince)) {
    for (const [key, value] of Object.entries(missingSince)) {
      if (SHA256_HEX.test(key) && typeof value === 'number' && Number.isFinite(value)) {
        loaded.data.missingSince[key] = value;
      }
    }
  }
  return loaded;
}

export class LinkRegistry {
  readonly #options: LinkRegistryOptions;
  /** Changes of the file, one after another. */
  #writes: Promise<unknown> = Promise.resolve();
  #reads = 0;
  #changes = 0;
  #cache: { mtimeMs: number; size: number; loaded: Loaded } | null = null;
  /** The states looked up lately, by key. */
  readonly #looks = new Map<string, { at: number; look: LinkLook }>();

  constructor(options: LinkRegistryOptions) {
    this.#options = options;
  }

  #now(): number {
    return this.#options.now?.() ?? Date.now();
  }

  /** The path of `file` as the system spells it (with the links resolved); NOT_FOUND when it cannot be read. */
  async realPath(file: string): Promise<string> {
    try {
      return await this.#realpath(file);
    } catch (error) {
      throw new OrdError('NOT_FOUND', 'That file could not be read.', error);
    }
  }

  #realpath(file: string): Promise<string> {
    return (this.#options.realpath ?? realpathNative)(file);
  }

  #file(): string {
    return path.join(this.#options.folder(), MEDIA_FILE);
  }

  /** How many times the file was read from the disk (the registry keeps what it read while the file stays as it is). */
  get reads(): number {
    return this.#reads;
  }

  /** How many times this process has written the file. */
  get changes(): number {
    return this.#changes;
  }

  /**
   * What `media.json` holds. A file that is not there is an empty registry; any other failure
   * (the file is held by another program, the disk fails) throws: an unreadable registry is never
   * taken for an empty one, which a change would write over. A damaged file is read as empty
   * and set aside by the next change; one of a newer version is read as empty too (`newer`).
   */
  async #load(): Promise<Loaded> {
    const file = this.#file();
    let info: Awaited<ReturnType<typeof stat>>;
    try {
      info = await stat(file);
    } catch (error) {
      const missing = (error as NodeJS.ErrnoException).code === 'ENOENT' && !(await isLink(file));
      if (missing) return emptyLoaded();
      throw unusable('it cannot be read', error);
    }
    if (this.#cache?.mtimeMs === info.mtimeMs && this.#cache.size === info.size) {
      return this.#cache.loaded;
    }
    let text: string;
    try {
      text = await readFile(file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return emptyLoaded();
      throw unusable('it cannot be read', error);
    }
    this.#reads++;
    let loaded: Loaded;
    try {
      loaded = parseRecords(text);
    } catch (error) {
      if (error instanceof NotThisRegistry) return emptyLoaded(error.reason);
      throw error;
    }
    this.#cache = { mtimeMs: info.mtimeMs, size: info.size, loaded };
    return loaded;
  }

  async #read(): Promise<RegistryData> {
    return (await this.#load()).data;
  }

  async refuseNewer(): Promise<void> {
    if ((await this.#load()).newer) throw new OrdError('NEWER_VERSION', NEWER_LIST);
  }

  /** Changes the registry as `change` says, one change at a time, and writes it. */
  #change<T>(change: (data: RegistryData) => T): Promise<T> {
    const next = this.#writes.then(async () => {
      await this.#options.refuseWrites?.();
      await this.refuseNewer();
      const loaded = await this.#load();
      // A file that is not this version's registry is kept beside the one made anew (never silently lost).
      if (loaded.asideReason !== null) await this.#setAside(loaded.asideReason);
      // The change is made to a copy: the registry that is held is replaced only once the file is written.
      const data = structuredClone(loaded.data);
      const result = change(data);
      const damaged = damagedIn(loaded.other.damaged, data.files, data.links);
      const other = { ...loaded.other, damaged };
      await mkdir(this.#options.folder(), { recursive: true });
      const text = `${JSON.stringify(
        {
          format: MEDIA_FORMAT,
          version: MEDIA_VERSION,
          ...other.rest,
          files: { ...other.files, ...entriesToWrite(data.files, damaged) },
          links: { ...other.links, ...entriesToWrite(data.links, damaged) },
          ...(Object.keys(data.missingSince).length === 0
            ? {}
            : { missingSince: data.missingSince }),
        },
        null,
        2,
      )}\n`;
      await writeFileAtomic(this.#file(), text);
      this.#changes++;
      const info = await stat(this.#file());
      this.#cache = {
        mtimeMs: info.mtimeMs,
        size: info.size,
        loaded: { ...emptyLoaded(), data, other },
      };
      return result;
    });
    this.#writes = next.catch(() => undefined);
    return next;
  }

  async #setAside(reason: string): Promise<void> {
    // When it cannot be set aside it is not written over either: what it holds may still be wanted.
    await rename(
      this.#file(),
      `${this.#file()}.${reason}-${this.#now()}-${randomBytes(3).toString('hex')}`,
    ).catch((error: unknown) => {
      throw unusable('the old file cannot be set aside', error);
    });
    this.#cache = null;
  }

  /** The record of the file held in the library `sha256`; null when there is none. */
  async fileRecord(sha256: string): Promise<FileRecord | null> {
    return (await this.#read()).files[sha256] ?? null;
  }

  /** Every file record, by hash. */
  async fileRecords(): Promise<ReadonlyMap<string, FileRecord>> {
    return new Map(Object.entries((await this.#read()).files));
  }

  /** Records where the file held in the library `sha256` came from (the first record is kept, and completed; see `keptSource`). */
  async recordFile(sha256: string, record: FileRecord, replaces?: string): Promise<void> {
    await this.#change((data) => {
      const before = data.files[sha256];
      // What the first record says stays; what it lacks (a file kept as it was, converted from the same source later) is filled in.
      data.files[sha256] =
        before === undefined
          ? record
          : {
              ...before,
              converted: before.converted ?? record.converted,
              source: keptSource(before.source, record.source, replaces),
              // `...before` keeps the first record's mark: a file the user added first stays theirs.
            };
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

  /** Like {@link link}; NOT_FOUND, or NEWER_VERSION, when it is not known. */
  async known(key: string): Promise<LinkRecord> {
    const record = await this.link(key);
    if (record !== null) return record;
    await this.refuseNewer();
    throw new OrdError('NOT_FOUND', 'That file is not linked.');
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
    details: {
      type: AssetType;
      durationMs: number | null;
      sounds: SoundChoice;
      video: boolean;
      beatmapVideo?: BeatmapVideoOrigin;
    },
  ): Promise<{ key: string; existing: boolean }> {
    const real = await this.realPath(file);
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
      video: details.video,
      ...(details.beatmapVideo === undefined ? {} : { beatmapVideo: details.beatmapVideo }),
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
  async setCopy(key: string, copy: string, shared = false): Promise<void> {
    await this.#change((data) => {
      const record = data.links[key];
      if (record === undefined) return;
      record.copy = copy;
      record.copyShared = shared;
    });
    this.#looks.delete(key);
  }

  /**
   * Registers the file now at the registered path as the linked file `key` again (the change is
   * accepted); `details` are what the new content is (its kind and length).
   */
  async acceptChange(
    key: string,
    details: { type: AssetType; durationMs: number | null; video: boolean },
  ): Promise<void> {
    const print = await fingerprintOf((await this.known(key)).path);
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
        video: details.video,
        copy: null,
        copyShared: false,
      });
    });
    this.#looks.delete(key);
    await this.#options.forgetCaches?.(key);
  }

  /** Points the linked file `key` at `file` (another file, or the same one somewhere else). */
  async relink(
    key: string,
    file: string,
    details: { type: AssetType; durationMs: number | null; video: boolean },
  ): Promise<void> {
    await this.known(key);
    const real = await this.realPath(file);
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
        video: details.video,
        copy: null,
        copyShared: false,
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
      const { newer } = await this.#load();
      const note = newer ? NEWER_LIST : 'This file is not linked on this computer.';
      return { state: 'offline', note, displayPath: '' };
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
        await this.#touch(key, info.mtimeMs).catch(() => {});
        return { state: 'ok', note: null, displayPath: where };
      }
    }
    return {
      state: 'changed',
      note: `Was ${sizeText(record.bytes, 2)} when linked, is ${sizeText(info.size, 2)} now (modified ${timeText(info.mtimeMs)}). Clips may now show other frames.`,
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
    const { files, missingSince } = await this.#read();
    if (!gone.some((sha256) => sha256 in files || sha256 in missingSince)) return;
    await this.#change((data) => {
      for (const sha256 of gone) {
        delete data.files[sha256];
        delete data.missingSince[sha256];
      }
    });
  }

  /** The files `gone` left the library now, whenever they were missing before. */
  async restartMissing(gone: readonly string[]): Promise<void> {
    const { missingSince } = await this.#read();
    if (!gone.some((sha256) => sha256 in missingSince)) return;
    await this.#change((data) => {
      for (const sha256 of gone) delete data.missingSince[sha256];
    });
  }

  /** The hashes the registry holds a file record of. */
  async recordedHashes(): Promise<string[]> {
    return Object.keys((await this.#read()).files);
  }

  /**
   * Notes which of the records are of files the library no longer holds. `missing` is every hash
   * that has a record (here or elsewhere) and no file now. A hash seen missing for the first time
   * is stamped with the time; one back in the library loses its stamp. The file records of the
   * hashes missing for `maxAgeMs` or more are forgotten with their stamps, and those hashes are
   * returned so that the caller forgets its own records of them. Only records change.
   */
  async sweepMissing(missing: ReadonlySet<string>, maxAgeMs: number): Promise<string[]> {
    const { missingSince } = await this.#read();
    if (missing.size === 0 && Object.keys(missingSince).length === 0) return [];
    return this.#change((data) => {
      const now = this.#now();
      const expired: string[] = [];
      for (const sha256 of Object.keys(data.missingSince)) {
        if (!missing.has(sha256)) delete data.missingSince[sha256];
      }
      for (const sha256 of missing) {
        const since = data.missingSince[sha256];
        // A stamp from the future (the clock was set back) starts again.
        if (since === undefined || since > now) data.missingSince[sha256] = now;
        else if (now - since >= maxAgeMs) expired.push(sha256);
      }
      for (const sha256 of expired) {
        delete data.files[sha256];
        delete data.missingSince[sha256];
      }
      return expired;
    });
  }
}
