/**
 * The studio's projects, one file each in the library's `projects` folder. A file is named by
 * its project's id (`<id>.json`; a file whose name is not an id is not a project and is left
 * alone), and its text is one JSON object whose first line holds everything but the project
 * itself:
 *
 *     {"format":"…","version":1,"id":"…","meta":{…},"project":
 *     <the project, compact JSON>}
 *
 * (after the meta, a vertical project's `"shape":"vertical"`) so that listing the projects reads
 * one short line of each file. Writes replace a file at once (never half written). A file that cannot be read as a
 * project is set aside as `<name>.damaged` when its project is opened, so that it affects no
 * other project and a new project can take its place.
 */

import { createHash } from 'node:crypto';
import type { Stats } from 'node:fs';
import { constants } from 'node:fs';
import { copyFile, mkdir, open, readFile, readdir, rm, stat } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import path from 'node:path';
import {
  MAX_PROJECT_BYTES,
  PROJECT_FORMAT,
  checkProjectMeta,
  playsOfNewerMeta,
  foldName,
  isLaterVersion,
  isProjectId,
  madeByNewer,
  newProjectId,
  projectIdOfFile,
  versionNames,
} from '@ord/core';
import type {
  FrameShape,
  ProjectMeta,
  ProjectPlay,
  ProjectSummary,
  StoredProject,
} from '@ord/core';
import { storedShapeOf } from '@ord/core/edit';
import { setAside } from '../fs/aside.ts';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { removeAtomicTemporaries } from '../fs/temporaries.ts';
import { OrdError } from '../errors.ts';
import { filesystemFailure } from '../fs/failures.ts';
import { isTrashLock, retryWhileLocked } from '../fs/file-locks.ts';
import { isRecord } from '../fs/json-guards.ts';
import { requireFileReachable, requireReachable } from '../fs/reachable.ts';
import type { TrashItem } from '../fs/trash.ts';
import { V1_BACKUP_SUFFIX, copiedFrom, keysByName, scanUses } from '../fs/used-keys.ts';
import type { NamedKeys } from '../fs/used-keys.ts';
import { WriteTracker } from '../fs/write-tracker.ts';
import { checkedName } from './checks.ts';

/**
 * The project file format's version, which every write stamps. Version 1 (what 0.1.0 to 0.2.2
 * wrote) is still read: the page upgrades its project to this version (`upgradeStoredProject`)
 * and writes it back, and the first write over a version 1 file keeps that file as
 * `<id>.json.v1-backup`. A file of a newer version is not read, and
 * stays as it is.
 */
const PROJECT_VERSION = 2;

/** The versions of a project file that are read. */
const READABLE_VERSIONS: readonly number[] = [1, PROJECT_VERSION];

function isKeptCopy(name: string): boolean {
  return copiedFrom(name)?.endsWith('.json') === true;
}

/** The first line of a project file is at most this long, bytes. */
const HEADER_BYTES = 16 * 1024;

function shapeField(shape: unknown): { shape?: 'vertical' } {
  return shape === 'vertical' ? { shape } : {};
}

function shapeOfProject(project: unknown): FrameShape {
  return isRecord(project) ? storedShapeOf(project.timeline) : 'horizontal';
}

/** The shape of the project `rest` (the text after the first line of a file) holds. */
function shapeOfBody(rest: string, header: Header): FrameShape {
  try {
    return shapeOfProject(JSON.parse(rest.slice(0, rest.lastIndexOf('}'))));
  } catch {
    return header.shape ?? 'horizontal';
  }
}

/**
 * The first line of a project file: the header without its closing brace, up to the project
 * field. `version` is the format of the project that follows: the current one for a project
 * the page wrote, the file's own for a body that is copied as it is (a rename or a copy).
 */
function headerLine(
  id: string,
  meta: ProjectMeta,
  shape: FrameShape,
  version = PROJECT_VERSION,
): string {
  const header = JSON.stringify({
    format: PROJECT_FORMAT,
    version,
    id,
    meta,
    ...shapeField(shape),
  });
  return `${header.slice(0, -1)},"project":`;
}

/** The file text of a project: the header on the first line, then the project. */
function projectFileText(
  id: string,
  meta: ProjectMeta,
  project: unknown,
  version = PROJECT_VERSION,
): string {
  return `${headerLine(id, meta, shapeOfProject(project), version)}\n${JSON.stringify(project)}}\n`;
}

interface Header {
  id: string;
  meta: ProjectMeta;
  /** The format version of the project that follows (one of {@link READABLE_VERSIONS}). */
  version: number;
  shape?: 'vertical';
}

/** The header `value` holds; null when it is not a project file's. */
function headerOf(value: unknown): Header | null {
  if (
    !isRecord(value) ||
    value.format !== PROJECT_FORMAT ||
    typeof value.version !== 'number' ||
    !READABLE_VERSIONS.includes(value.version)
  ) {
    return null;
  }
  if (!isProjectId(value.id)) return null;
  const meta = checkProjectMeta(value.meta);
  return 'problem' in meta
    ? null
    : { id: value.id, meta, version: value.version, ...shapeField(value.shape) };
}

/** `line`, the first line of a project file, parsed as a header; null when it cannot be. */
function parseHeaderLine(line: string): Header | null {
  if (!line.endsWith(',"project":')) return null;
  try {
    return headerOf(JSON.parse(`${line.slice(0, -'"project":'.length)}"project":null}`));
  } catch {
    return null;
  }
}

/** The start of a file as every version writes it, up to the version. */
const FORMAT_START = new RegExp(`^\\{"format":"${PROJECT_FORMAT}","version":(\\d{1,9})[,}]`);

interface NewerHeader {
  newer: { plays: ProjectPlay[] };
  shape?: 'vertical';
}

/** What the first line of a newer version's file tells; no plays when it is built another way. */
function newerHeader(line: string): NewerHeader {
  try {
    const header: unknown = JSON.parse(line.replace(/,"project":$/, '}'));
    if (!isRecord(header)) return { newer: { plays: [] } };
    return { newer: { plays: playsOfNewerMeta(header.meta) }, ...shapeField(header.shape) };
  } catch {
    return { newer: { plays: [] } };
  }
}

/** The first line of the open file `handle`: a header, what a newer version's file tells, or null. */
async function firstLineOf(handle: FileHandle): Promise<Header | NewerHeader | null> {
  const buffer = Buffer.alloc(HEADER_BYTES);
  const { bytesRead } = await handle.read(buffer, 0, HEADER_BYTES, 0);
  const text = buffer.subarray(0, bytesRead).toString('utf-8');
  const end = text.indexOf('\n');
  if (isLaterVersion(Number(FORMAT_START.exec(text)?.[1]), PROJECT_VERSION)) {
    return newerHeader(end < 0 ? text : text.slice(0, end));
  }
  if (end < 0) return null;
  return parseHeaderLine(text.slice(0, end));
}

async function readFirstLine(file: string): Promise<Header | NewerHeader | null> {
  const handle = await open(file, 'r');
  try {
    return await firstLineOf(handle);
  } finally {
    await handle.close();
  }
}

/**
 * What the file written as `text` at `temporary` is, from the open file; undefined when it cannot
 * be looked at.
 */
async function seenOf(temporary: string, text: string): Promise<Seen | undefined> {
  try {
    const handle = await open(temporary, 'r');
    try {
      const info = await handle.stat();
      return { size: info.size, modifiedMs: info.mtimeMs, bodyHash: bodyHashOf(text) };
    } finally {
      await handle.close();
    }
  } catch {
    return undefined;
  }
}

async function readAll(handle: FileHandle, bytes: number): Promise<Buffer> {
  const buffer = Buffer.alloc(bytes);
  let at = 0;
  while (at < bytes) {
    const { bytesRead } = await handle.read(buffer, at, bytes - at, at);
    if (bytesRead === 0) break;
    at += bytesRead;
  }
  return buffer.subarray(0, at);
}

/** The SHA-256 of what follows the first line of a project file (`file` is its whole text). */
function bodyHashOf(file: Buffer | string): string {
  const hash = createHash('sha256');
  if (typeof file === 'string') hash.update(file.slice(file.indexOf('\n') + 1), 'utf-8');
  else hash.update(file.subarray(file.indexOf(0x0a) + 1));
  return hash.digest('hex');
}

interface Seen {
  readonly size: number;
  readonly modifiedMs: number;
  readonly bodyHash: string;
}

interface Opened {
  readonly info: Stats;
  /** Null when the first line is not one of a project file of a readable version. */
  readonly header: Header | null;
}

function isNewer(first: Header | NewerHeader | null): first is NewerHeader {
  return first !== null && 'newer' in first;
}

async function refuseNewer(file: string): Promise<void> {
  if (isNewer(await readFirstLine(file).catch(() => null))) {
    throw new OrdError('NEWER_VERSION', madeByNewer('This project'));
  }
}

/** The write that gives the new file the time `ms` (whole milliseconds, as listed). */
function atTime(ms: number): { modifiedAt: number } {
  // Half a millisecond over, so that the clock's rounding cannot take the whole one off.
  return { modifiedAt: (ms + 0.5) / 1000 };
}

const OPEN_RETRY_DELAYS_MS = [25, 50, 100, 200, 400, 500, 500];

const CHANGED_ELSEWHERE = 'This project was changed elsewhere since it was opened here.';

const LIBRARY_FOLDER = 'The library folder';
const NOT_SAVED = 'the project was not saved';
const NOT_DELETED = 'the project was not deleted';
const NOT_READ = 'the projects were not read';

/** The error a failed write gives: what the page tells the user. */
function writeError(error: unknown): unknown {
  return filesystemFailure(error, NOT_SAVED, 'write', { place: LIBRARY_FOLDER }) ?? error;
}

function trashError(error: unknown): unknown {
  if (isTrashLock(error)) {
    return new OrdError(
      'IN_USE',
      'Its file is open in another program. Close it there, then try again.',
      error,
    );
  }
  return (
    filesystemFailure(error, NOT_DELETED, 'write', { place: LIBRARY_FOLDER }) ??
    new OrdError('WRITE_FAILED', 'The system’s trash did not take its file.', error)
  );
}

export class ProjectStore {
  readonly #folder: () => string;
  readonly #warn: (message: string, error?: unknown) => void;
  readonly #refuseWrites: () => Promise<void>;
  readonly #writes = new WriteTracker();
  /** Each project file as this run last read or wrote it, by id. */
  readonly #seen = new Map<string, Seen>();
  /** How many times the entry of each id in `#seen` was changed. */
  readonly #changes = new Map<string, number>();
  /** The end of the last save asked for: saves run one after the other, so that the checks of a new project hold. */
  #lastSave: Promise<unknown> = Promise.resolve();

  /** `folder` gives the folder (in the library's, which can move). */
  constructor(
    folder: () => string,
    warn: (message: string, error?: unknown) => void,
    refuseWrites: () => Promise<void> = async () => {},
  ) {
    this.#folder = folder;
    this.#warn = warn;
    this.#refuseWrites = refuseWrites;
  }

  #file(id: string): string {
    return path.join(this.#folder(), `${id}.json`);
  }

  /** Without the library folder every project would look deleted; `done` says what was left undone. */
  #requireLibrary(done: string): Promise<void> {
    return requireReachable(this.#folder(), LIBRARY_FOLDER, done);
  }

  async #names(): Promise<string[]> {
    try {
      return await readdir(this.#folder());
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      await this.#requireLibrary(NOT_READ);
      return [];
    }
  }

  async #ids(): Promise<string[]> {
    return (await this.#names()).flatMap((name) => projectIdOfFile(name) ?? []);
  }

  /** Every project, the most recently saved first; a file that cannot be read is listed damaged. */
  async list(): Promise<ProjectSummary[]> {
    let someGone = false;
    const summaries = await Promise.all(
      (await this.#ids()).map(async (id): Promise<ProjectSummary | null> => {
        const file = this.#file(id);
        let info: Stats | undefined;
        let header: Header | NewerHeader | null = null;
        try {
          info = await stat(file);
          if (!info.isFile()) return null;
          header = await readFirstLine(file);
        } catch (error) {
          // Deleted meanwhile: it is not a project any more.
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            someGone = true;
            return null;
          }
          this.#warn(`The project file ${id} cannot be read.`, error);
        }
        if (info === undefined) return null;
        // A header that names another project than the file's is not the file's own.
        const own = header !== null && !isNewer(header) && header.id === id ? header : null;
        return {
          id,
          meta: own?.meta ?? null,
          modifiedAt: Math.floor(info.mtimeMs),
          bytes: info.size,
          damaged: own === null,
          ...shapeField(own?.shape),
          ...(isNewer(header) ? { newer: header.newer, ...shapeField(header.shape) } : {}),
        };
      }),
    );
    if (someGone) await this.#requireLibrary(NOT_READ);
    return summaries
      .filter((entry) => entry !== null)
      .sort((a, b) => b.modifiedAt - a.modifiedAt || (a.id < b.id ? -1 : 1));
  }

  /**
   * The project `id` as its file holds it, or, as a text, why the file cannot be read as a
   * project.
   */
  async #read(id: string, toEdit: boolean): Promise<StoredProject | string> {
    const file = this.#file(id);
    // A save that ran meanwhile kept what the file is now: this read may be of the file before it.
    const changes = this.#changes.get(id);
    const keep = (seen: Seen | undefined): void => {
      if (this.#changes.get(id) === changes) this.#remember(id, seen);
    };
    const forget = <T>(answer: T): T => {
      keep(undefined);
      return answer;
    };
    let info: Stats;
    let bytes: Buffer;
    try {
      const handle = await open(file, 'r');
      try {
        info = await handle.stat();
        if (!info.isFile()) return forget({ status: 'missing' });
        if (isNewer(await firstLineOf(handle))) return forget({ status: 'newer' });
        if (info.size > MAX_PROJECT_BYTES * 2) return 'it is too large';
        bytes = await readAll(handle, info.size);
      } finally {
        await handle.close();
      }
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (code === 'EISDIR') return forget({ status: 'missing' });
      if (code !== 'ENOENT') throw error;
      await this.#requireLibrary(NOT_READ);
      return forget({ status: 'missing' });
    }
    const modifiedAt = Math.floor(info.mtimeMs);
    let parsed: unknown;
    try {
      parsed = JSON.parse(bytes.toString('utf-8'));
    } catch {
      return 'it is not JSON';
    }
    const header = headerOf(parsed);
    if (header === null || header.id !== id || !isRecord(parsed) || !('project' in parsed)) {
      return 'it is not the project it is named for';
    }
    // Only what the studio opens to edit is what its later saves must find there.
    if (toEdit) keep({ size: info.size, modifiedMs: info.mtimeMs, bodyHash: bodyHashOf(bytes) });
    return {
      status: 'ok',
      project: parsed.project,
      meta: header.meta,
      modifiedAt,
      version: header.version === 1 ? 1 : 2,
    };
  }

  /**
   * The project `id`; a file that cannot be read is set aside and answered as damaged, unless the
   * reader only peeks (a window that must change nothing). The file of a newer version stays.
   */
  async get(id: string, peek = false): Promise<StoredProject> {
    const first = await this.#read(id, !peek);
    if (typeof first !== 'string') return first;
    if (peek) return { status: 'damaged' };
    // Moving a file is a change like a write: in order with them. A change made meanwhile may have
    // mended the file, so only a file that is still unreadable is set aside.
    return this.#serial(async () => {
      const again = await this.#read(id, true);
      if (typeof again !== 'string') return again;
      const file = this.#file(id);
      try {
        await this.#refuseWrites();
        const aside = await setAside(file);
        this.#remember(id, undefined);
        this.#warn(
          `The project file ${path.basename(file)} was set aside as ${path.basename(aside)}: ${again}.`,
        );
      } catch (error) {
        this.#warn(`The project file ${path.basename(file)} cannot be read (${again}).`, error);
      }
      return { status: 'damaged' };
    });
  }

  /**
   * Sets the file of the project `id` aside (the page found it unusable): the name it was kept
   * under, or null when there is no file.
   */
  async setAside(id: string): Promise<string | null> {
    return this.#serial(async () => {
      await refuseNewer(this.#file(id));
      try {
        const aside = path.basename(await setAside(this.#file(id)));
        this.#remember(id, undefined);
        return aside;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        await this.#requireLibrary(NOT_READ);
        return null;
      }
    });
  }

  /** Whether the project file `id` is there. */
  async #exists(id: string): Promise<boolean> {
    try {
      return (await stat(this.#file(id))).isFile();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }

  /**
   * Writes the project `id`, replacing the one there. With `create` it must be a new project:
   * CONFLICT when the id is taken or another version of the same play has the name (the checks and
   * the write are one step, however many saves are asked for). Without it the project must be
   * there: NOT_FOUND when it was deleted meanwhile; its name, play and creation time stay as the
   * file has them (another window may have renamed it), and the rest of `meta` and the project
   * are replaced. With `keepTime` (and no `create`) the file keeps the time it was saved last:
   * the change is no edit of the user's, so it does not make the version the play opens with.
   * `version` is the format of `project`: the page's own writes are the current one; an imported
   * project of version 1 is written as it came, for the page to upgrade when it first opens it.
   */
  async save(
    id: string,
    meta: ProjectMeta,
    project: unknown,
    create: boolean,
    keepTime = false,
    version = PROJECT_VERSION,
  ): Promise<void> {
    if (
      Buffer.byteLength(projectFileText(id, meta, project, version), 'utf-8') > MAX_PROJECT_BYTES
    ) {
      throw new OrdError('BAD_REQUEST', 'That project is larger than a project may be.');
    }
    await this.#serial(async () => {
      await this.#requireLibrary(NOT_SAVED);
      let written = meta;
      let opened: Opened | null = null;
      if (create) {
        if (await this.#exists(id)) {
          throw new OrdError('CONFLICT', 'A project with this id already exists.');
        }
        await this.#requireFreeName(meta.plays[0]!, meta.name, null);
      } else {
        opened = await this.#openUnchanged(id);
        // A file whose header cannot be read is replaced as the page describes it.
        const own = opened.header;
        if (own?.id === id) {
          const { name, plays, createdAt } = own.meta;
          written = { ...meta, name, plays, createdAt };
        }
      }
      await mkdir(this.#folder(), { recursive: true });
      const timeBefore = keepTime && opened !== null ? Math.floor(opened.info.mtimeMs) : null;
      if (opened?.header?.version === 1) await this.#keepVersion1(id);
      const text = projectFileText(id, written, project, version);
      const checked = opened?.info;
      await this.#write(id, text, {
        ...(timeBefore === null ? {} : atTime(timeBefore)),
        ...(checked === undefined ? {} : { check: () => this.#requireStill(id, checked) }),
      });
    });
  }

  /**
   * NOT_FOUND when the file is not there; CHANGED_ELSEWHERE when it is not as this run last saw
   * it, or a newer version wrote it. The size and time come from the open file: the Windows SMB
   * client answers a look by path from a cache kept 10 seconds by default (FileInfoCacheLifetime,
   * https://learn.microsoft.com/en-us/windows-server/administration/performance-tuning/role/file-server/).
   */
  async #openUnchanged(id: string): Promise<Opened> {
    const handle = await this.#openToSave(id);
    try {
      const info = await handle.stat();
      if (!info.isFile()) throw new OrdError('NOT_FOUND', 'That project is not there any more.');
      const first = await firstLineOf(handle).catch(() => null);
      if (isNewer(first)) throw new OrdError('CHANGED_ELSEWHERE', madeByNewer('This project'));
      if (!(await this.#isAsSeen(id, info, handle))) {
        throw new OrdError('CHANGED_ELSEWHERE', CHANGED_ELSEWHERE);
      }
      return { info, header: first };
    } finally {
      await handle.close();
    }
  }

  /** A file this run has not seen counts as unchanged; the same body with another time is the same. */
  async #isAsSeen(id: string, info: Stats, handle: FileHandle): Promise<boolean> {
    const seen = this.#seen.get(id);
    if (seen === undefined) return true;
    if (seen.size === info.size && seen.modifiedMs === info.mtimeMs) return true;
    if (info.size > MAX_PROJECT_BYTES * 2) return false;
    return bodyHashOf(await readAll(handle, info.size)) === seen.bodyHash;
  }

  /** NOT_FOUND when the file is not there. */
  async #openToSave(id: string): Promise<FileHandle> {
    try {
      return await retryWhileLocked(() => open(this.#file(id), 'r'), {
        delaysMs: OPEN_RETRY_DELAYS_MS,
      });
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (code !== 'ENOENT' && code !== 'EISDIR') throw error;
      await this.#requireLibrary(NOT_SAVED);
      throw new OrdError('NOT_FOUND', 'That project is not there any more.');
    }
  }

  /** CHANGED_ELSEWHERE when the file of `id` is no longer the one `checked` describes. */
  async #requireStill(id: string, checked: Stats): Promise<void> {
    const handle = await this.#openToSave(id);
    try {
      const info = await handle.stat();
      if (info.size !== checked.size || info.mtimeMs !== checked.mtimeMs) {
        throw new OrdError('CHANGED_ELSEWHERE', CHANGED_ELSEWHERE);
      }
    } finally {
      await handle.close();
    }
  }

  /**
   * Replaces the file of `id` with `text` and keeps what the new file is as seen; `check` runs
   * right before the replacing (and before each retry of it).
   */
  async #write(
    id: string,
    text: string,
    options: { modifiedAt?: number; check?: () => Promise<void> } = {},
  ): Promise<void> {
    let written: Seen | undefined;
    await writeFileAtomic(this.#file(id), text, {
      ...options,
      beforeRename: async (temporary) => {
        await options.check?.();
        written = await seenOf(temporary, text);
      },
    });
    this.#remember(id, written);
  }

  #remember(id: string, seen: Seen | undefined): void {
    this.#changes.set(id, (this.#changes.get(id) ?? 0) + 1);
    if (seen === undefined) this.#seen.delete(id);
    else this.#seen.set(id, seen);
  }

  /**
   * Keeps the file of the project `id` beside it as `<id>.json.v1-backup` when it is a version 1
   * file and no backup is there yet: what the write that follows replaces. Only the first is kept,
   * so the backup is always the project as the version that wrote it left it.
   */
  async #keepVersion1(id: string): Promise<void> {
    const file = this.#file(id);
    const backup = `${file}${V1_BACKUP_SUFFIX}`;
    try {
      await copyFile(file, backup, constants.COPYFILE_EXCL);
    } catch (error) {
      // Kept by an earlier write: that is the backup.
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }

  /**
   * Runs `task` (a change of the files) after those asked for before it, counted as in flight
   * for {@link idle}; a failed write is told as the page shows it.
   */
  async #serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#lastSave.then(task, task);
    this.#lastSave = run.catch(() => undefined);
    try {
      return await this.#writes.track(() => run);
    } catch (error) {
      throw writeError(error);
    }
  }

  /** CONFLICT when a version of the play other than `except` already has `name` (case aside). */
  async #requireFreeName(play: ProjectPlay, name: string, except: string | null): Promise<void> {
    const others = (await this.list()).filter((entry) => entry.id !== except);
    const wanted = foldName(name);
    const same = versionNames(others, play).find((taken) => foldName(taken) === wanted);
    if (same !== undefined) {
      throw new OrdError('CONFLICT', `This play already has a version called "${same}".`);
    }
  }

  /** The header and the rest of the file of the project `id` (the project as it was written). */
  async #readForCopy(id: string): Promise<{
    meta: ProjectMeta;
    version: number;
    shape: FrameShape;
    rest: string;
    modifiedMs: number;
  }> {
    const file = this.#file(id);
    let text: string;
    let modifiedMs: number;
    try {
      const info = await stat(file);
      if (!info.isFile() || info.size > MAX_PROJECT_BYTES * 2) throw new Error('not a project');
      modifiedMs = Math.floor(info.mtimeMs);
      text = await readFile(file, 'utf-8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        await this.#requireLibrary(NOT_READ);
        throw new OrdError('NOT_FOUND', 'That project is not there.');
      }
      throw new OrdError('BAD_REQUEST', 'That project file cannot be read.', error);
    }
    const end = text.indexOf('\n');
    const header = end < 0 ? null : parseHeaderLine(text.slice(0, end));
    if (header === null || header.id !== id) {
      await refuseNewer(file);
      throw new OrdError('BAD_REQUEST', 'That project file cannot be read.');
    }
    const rest = text.slice(end + 1);
    return {
      meta: header.meta,
      version: header.version,
      shape: shapeOfBody(rest, header),
      rest,
      modifiedMs,
    };
  }

  /** The summary of the project `id` as listed. */
  async #summaryOf(id: string): Promise<ProjectSummary> {
    const found = (await this.list()).find((entry) => entry.id === id);
    if (found === undefined) throw new OrdError('NOT_FOUND', 'That project is not there.');
    return found;
  }

  /**
   * Gives the project `id` the name `name` (cut of the spaces around it) and changes nothing
   * else of it, the time it was saved last included: a rename is not an edit, so it does not
   * make the version the play opens with. NOT_FOUND when it is not there, CONFLICT when another version of its play has the
   * name, BAD_REQUEST for a name that is not one.
   */
  async rename(id: string, name: string): Promise<ProjectSummary> {
    const wanted = checkedName(name);
    await this.#serial(async () => {
      const { meta, version, shape, rest, modifiedMs } = await this.#readForCopy(id);
      await this.#requireFreeName(meta.plays[0]!, wanted, id);
      const seen = this.#seen.get(id);
      await this.#write(
        id,
        `${headerLine(id, { ...meta, name: wanted }, shape, version)}\n${rest}`,
        atTime(modifiedMs),
      );
      // The rename keeps a body written elsewhere, which must still stop the studio's next save.
      if (seen !== undefined && seen.bodyHash !== bodyHashOf(`\n${rest}`)) this.#remember(id, seen);
    });
    return this.#summaryOf(id);
  }

  /**
   * Copies the project `id` as a new project called `name`, made now (its id, name and creation
   * time are new; the project itself is the same bytes). The errors of {@link rename}.
   */
  async duplicate(id: string, name: string): Promise<ProjectSummary> {
    const wanted = checkedName(name);
    const copy = await this.#serial(async () => {
      const { meta, version, shape, rest } = await this.#readForCopy(id);
      await this.#requireFreeName(meta.plays[0]!, wanted, null);
      let copyId = newProjectId();
      while (await this.#exists(copyId)) copyId = newProjectId();
      await this.#write(
        copyId,
        `${headerLine(copyId, { ...meta, name: wanted, createdAt: Date.now() }, shape, version)}\n${rest}`,
      );
      return copyId;
    });
    return this.#summaryOf(copy);
  }

  /**
   * Moves the project file `id` to the trash; NOT_FOUND when there is none. In order with the
   * writes, so that a rename or copy under way cannot bring the file back.
   */
  async delete(id: string, trash: TrashItem): Promise<void> {
    await this.#serial(async () => {
      await this.#requireLibrary(NOT_DELETED);
      if (!(await this.#ids()).includes(id)) {
        throw new OrdError('NOT_FOUND', 'That project is not there.');
      }
      await trash(this.#file(id)).catch(async (error: unknown) => {
        await this.#requireLibrary(NOT_DELETED);
        throw trashError(error);
      });
      this.#remember(id, undefined);
      // The copy kept of a version 1 file goes with the project, which is gone even when this fails.
      const backup = `${this.#file(id)}${V1_BACKUP_SUFFIX}`;
      await rm(backup, { force: true }).catch((error: unknown) =>
        this.#warn(`The backup of the deleted project ${id} could not be removed.`, error),
      );
    });
  }

  /** Resolves once the writes asked for so far have ended. */
  idle(): Promise<void> {
    return this.#writes.idle();
  }

  /** Removes the temporary files of writes that a crash left, when older than `maxAgeMs`. */
  removeStaleTemporaries(now: number, maxAgeMs: number): Promise<void> {
    return removeAtomicTemporaries(this.#folder(), {
      isTarget: (target) => projectIdOfFile(target) !== null,
      now,
      maxAgeMs,
    });
  }

  /** Adds the hashes `file` holds; none for a project deleted meanwhile. */
  #scan(file: string, hashes: Set<string>): Promise<void> {
    return scanUses(file, hashes, 'the projects folder of the library', () =>
      requireFileReachable(file, LIBRARY_FOLDER, NOT_READ),
    );
  }

  /** The SHA-256 hashes the file of the project `id` holds; none when the file is gone. */
  async hashesOf(id: string): Promise<Set<string>> {
    const hashes = new Set<string>();
    await this.#scan(this.#file(id), hashes);
    return hashes;
  }

  /** The hashes in the project files that cannot be read as projects, one set for each. */
  async unreadableHashes(): Promise<Set<string>[]> {
    const readable = new Set(
      (await this.list()).filter((entry) => entry.meta !== null).map((entry) => entry.id),
    );
    const sets: Set<string>[] = [];
    for (const id of await this.#ids()) {
      if (!readable.has(id)) sets.push(await this.hashesOf(id));
    }
    return sets;
  }

  /**
   * Every SHA-256 the project files hold, read as text: the files the projects use, those of
   * projects this version cannot read included, and those of any other `.json` file of the
   * folder (a project file of an older form is read and never changed) and of the copies kept.
   * Throws when a file cannot be read, so that nothing is taken as unused because of it.
   */
  async hashes(): Promise<Set<string>> {
    const hashes = new Set<string>();
    for (const name of await this.#names()) {
      if (!name.endsWith('.json') && !isKeptCopy(name)) continue;
      await this.#scan(path.join(this.#folder(), name), hashes);
    }
    return hashes;
  }

  /** What each copy kept of a project file names, by name. */
  async copies(): Promise<NamedKeys[]> {
    const names = (await this.#names()).filter(isKeptCopy);
    return keysByName(this.#folder(), names, (file, keys) => this.#scan(file, keys));
  }
}
