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

import type { Stats } from 'node:fs';
import { constants } from 'node:fs';
import { copyFile, mkdir, open, readdir, rm, stat } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import path from 'node:path';
import {
  MAX_PROJECT_BYTES,
  foldName,
  madeByNewer,
  newProjectId,
  playsOfProject,
  projectIdOfFile,
  samePlays,
  versionNames,
} from '@ord/core';
import type {
  FrameShape,
  ProjectMeta,
  ProjectPlay,
  ProjectSummary,
  StoredProject,
} from '@ord/core';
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
import { checkedName, checkedPlays } from './checks.ts';
import {
  firstLineOf,
  headerLine,
  headerOf,
  isNewer,
  parseHeaderLine,
  projectFileText,
  readFirstLine,
  shapeField,
  shapeOfBody,
} from './project-header.ts';
import type { Header, NewerHeader, ProjectVersion } from './project-header.ts';
import { SeenFiles, bodyHashOf, readAll, seenOf } from './seen-files.ts';
import type { Found, Seen } from './seen-files.ts';

function isKeptCopy(name: string): boolean {
  return copiedFrom(name)?.endsWith('.json') === true;
}

interface Opened {
  readonly info: Stats;
  readonly found: Found;
  /** Null when the first line is not one of a project file of a readable version. */
  readonly header: Header | null;
}

async function refuseNewer(file: string): Promise<void> {
  if (isNewer(await readFirstLine(file).catch(() => null))) {
    throw new OrdError('NEWER_VERSION', madeByNewer('This project'));
  }
}

/** The write that gives the new file the time `ms` (whole milliseconds, as listed). */
function atTime(ms: number): { modifiedAt: number } {
  // Half a millisecond over: as seconds the number may fall 0.1 µs short, and a drive that keeps
  // whole 100 ns (NTFS, SMB: https://learn.microsoft.com/en-us/windows/win32/sysinfo/file-times)
  // may cut that to the millisecond before.
  return { modifiedAt: (ms + 0.5) / 1000 };
}

const OPEN_RETRY_DELAYS_MS = [25, 50, 100, 200, 400, 500, 500];

/** How many times a rename reads and writes the file when it is saved elsewhere meanwhile. */
const RENAME_TRIES = 3;

const CHANGED_ELSEWHERE = 'This project was changed elsewhere since it was opened here.';
const NOT_THERE = 'That project is not there any more.';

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
  readonly #seen = new SeenFiles();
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
    // A file away or of a newer version leaves what was seen: it may come back as another's.
    const keep = this.#seen.keeperFrom(id);
    let info: Stats;
    let bytes: Buffer;
    try {
      const handle = await open(file, 'r');
      try {
        info = await handle.stat();
        if (!info.isFile()) return { status: 'missing' };
        if (isNewer(await firstLineOf(handle))) return { status: 'newer' };
        if (info.size > MAX_PROJECT_BYTES * 2) return 'it is too large';
        bytes = await readAll(handle, info.size);
      } finally {
        await handle.close();
      }
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (code === 'EISDIR') return { status: 'missing' };
      if (code !== 'ENOENT') throw error;
      await this.#requireLibrary(NOT_READ);
      return { status: 'missing' };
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
    const plays = playsOfProject(header.meta.plays[0]!, parsed.project);
    if ('problem' in plays) return `its plays are wrong (${plays.problem})`;
    if (!samePlays(plays, header.meta.plays)) {
      return 'its time line is made for other plays than its first line says';
    }
    // Only what the studio opens to edit is what its later saves must find there.
    if (toEdit) keep({ size: info.size, modifiedMs: info.mtimeMs, bodyHash: bodyHashOf(bytes) });
    return {
      status: 'ok',
      project: parsed.project,
      meta: header.meta,
      modifiedAt,
      version: header.version,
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
        this.#seen.gone(id);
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
   * under, or null when there is no file. CHANGED_ELSEWHERE, the file left as it is, as for a save.
   */
  async setAside(id: string): Promise<string | null> {
    return this.#serial(async () => {
      if ((await this.#openUnchanged(id)) === null) return null;
      try {
        const aside = path.basename(await setAside(this.#file(id)));
        this.#seen.gone(id);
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
   * Writes the project `id`. With `create` it is a new one: CONFLICT when its id is taken (by more
   * than a file that a try told as failed made) or its play has a version of that name. Without it
   * the file keeps its name, first play and creation time (another window may have renamed it), and
   * with `keepTime` the time it was saved last. `version`: 1 for an imported project the page has
   * yet to upgrade.
   */
  async save(
    id: string,
    meta: ProjectMeta,
    project: unknown,
    create: boolean,
    keepTime = false,
    version?: ProjectVersion,
  ): Promise<void> {
    if (!samePlays(checkedPlays(meta.plays[0]!, project), meta.plays)) {
      throw new OrdError(
        'BAD_REQUEST',
        'The replays this project lists are not the ones its timeline uses.',
      );
    }
    if (
      Buffer.byteLength(projectFileText(id, meta, project, version), 'utf-8') > MAX_PROJECT_BYTES
    ) {
      throw new OrdError('BAD_REQUEST', 'That project is larger than a project may be.');
    }
    await this.#serial(async () => {
      await this.#requireLibrary(NOT_SAVED);
      const opened = await this.#openUnchanged(id);
      let written = meta;
      if (create) {
        this.#requireNoOther(id, opened);
        await this.#requireFreeName(meta.plays[0]!, meta.name, id);
      } else {
        if (opened === null) throw new OrdError('NOT_FOUND', NOT_THERE);
        // A file whose first line is no header is replaced as the page describes it.
        if (opened.header?.id === id) {
          const { name, plays, createdAt } = opened.header.meta;
          written = { ...meta, name, plays: checkedPlays(plays[0]!, project), createdAt };
        }
        if (opened.header?.version === 1) await this.#keepVersion1(id);
      }
      await mkdir(this.#folder(), { recursive: true });
      const text = projectFileText(id, written, project, version);
      const seen = await this.#write(id, text, {
        ...(keepTime && !create && opened !== null ? atTime(Math.floor(opened.info.mtimeMs)) : {}),
        lastLook: async (next) => {
          await this.#requireStill(id, opened?.found ?? null);
          this.#seen.tries(id, next.bodyHash);
        },
      });
      this.#seen.written(id, seen);
    });
  }

  /** CONFLICT when `opened` (null: no file) is another project than the new one `id`. */
  #requireNoOther(id: string, opened: Opened | null): void {
    if (opened === null) this.#seen.missed(id);
    else if (!this.#seen.hasTried(id, opened.found.bodyHash)) {
      throw new OrdError('CONFLICT', 'A project with this id already exists.');
    }
  }

  /**
   * The file of `id`, null when it is not there; CHANGED_ELSEWHERE when it is not as this run
   * expects it, or a newer version wrote it. The size and time come from the open file: the
   * Windows SMB client answers a look by path from a cache kept 10 seconds by default
   * (FileInfoCacheLifetime,
   * https://learn.microsoft.com/en-us/windows-server/administration/performance-tuning/role/file-server/).
   */
  #openUnchanged(id: string): Promise<Opened | null> {
    const opening = (): Promise<FileHandle> => open(this.#file(id), 'r');
    const waiting = retryWhileLocked(opening, { delaysMs: OPEN_RETRY_DELAYS_MS });
    return this.#lookAt(waiting, async (handle, info) => {
      const header = await firstLineOf(handle);
      if (isNewer(header)) throw new OrdError('CHANGED_ELSEWHERE', madeByNewer('This project'));
      const found = await this.#seen.look(id, info, handle);
      if (found === null) throw new OrdError('CHANGED_ELSEWHERE', CHANGED_ELSEWHERE);
      return { info, found, header };
    });
  }

  /** Runs `look` on the project file being opened, and closes it; null when it is not there. */
  async #lookAt<T>(
    opening: Promise<FileHandle>,
    look: (handle: FileHandle, info: Stats) => Promise<T>,
  ): Promise<T | null> {
    let handle: FileHandle;
    try {
      handle = await opening;
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (code !== 'ENOENT' && code !== 'EISDIR') throw error;
      await this.#requireLibrary(NOT_SAVED);
      return null;
    }
    try {
      const info = await handle.stat();
      return info.isFile() ? await look(handle, info) : null;
    } finally {
      await handle.close();
    }
  }

  /** Throws when the file of `id` is no longer the one `found` describes (null: no file). */
  async #requireStill(id: string, found: Found | null): Promise<void> {
    // A lock is not waited out here: the rename this runs before waits it out, and runs this again.
    const still = await this.#lookAt(open(this.#file(id), 'r'), (handle, info) =>
      this.#seen.isStill(id, found, info, handle),
    );
    if (still === null && found !== null) throw new OrdError('NOT_FOUND', NOT_THERE);
    if (still === false) throw new OrdError('CHANGED_ELSEWHERE', CHANGED_ELSEWHERE);
  }

  /**
   * Replaces the file of `id` with `text`; resolves to what the new file is. `lastLook` is given
   * that right before the replacing, and before each retry of it.
   */
  async #write(
    id: string,
    text: string,
    options: { modifiedAt?: number; lastLook?: (next: Seen) => Promise<void> } = {},
  ): Promise<Seen> {
    const { lastLook, ...times } = options;
    let next!: Seen;
    await writeFileAtomic(this.#file(id), text, {
      ...times,
      beforeRename: async (temporary) => {
        next = await seenOf(temporary, text);
        // Last: what is saved elsewhere between this look and the rename is written over.
        await lastLook?.(next);
      },
    });
    return next;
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

  /** The header and the rest of the project file `id` as written, and the file as it was read. */
  async #readForCopy(id: string): Promise<{
    meta: ProjectMeta;
    version: ProjectVersion;
    shape: FrameShape;
    rest: string;
    modifiedMs: number;
    found: Found;
  }> {
    const file = this.#file(id);
    let text: string;
    let found: Found;
    try {
      const handle = await open(file, 'r');
      try {
        const info = await handle.stat();
        if (!info.isFile() || info.size > MAX_PROJECT_BYTES * 2) throw new Error('not a project');
        const bytes = await readAll(handle, info.size);
        text = bytes.toString('utf-8');
        found = { size: info.size, modifiedMs: info.mtimeMs, bodyHash: bodyHashOf(bytes) };
      } finally {
        await handle.close();
      }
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
      modifiedMs: Math.floor(found.modifiedMs),
      found,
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
      for (let tries = 1; ; tries++) {
        const { meta, version, shape, rest, modifiedMs, found } = await this.#readForCopy(id);
        await this.#requireFreeName(meta.plays[0]!, wanted, id);
        try {
          const renamed = await this.#write(
            id,
            `${headerLine(id, { ...meta, name: wanted }, shape, version)}\n${rest}`,
            { ...atTime(modifiedMs), lastLook: () => this.#requireStill(id, found) },
          );
          this.#seen.renamed(id, renamed);
          return;
        } catch (error) {
          // Saved elsewhere since it was read: the new name goes on what was saved there.
          if (
            tries < RENAME_TRIES &&
            error instanceof OrdError &&
            error.code === 'CHANGED_ELSEWHERE'
          )
            continue;
          throw error;
        }
      }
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
      const written = await this.#write(
        copyId,
        `${headerLine(copyId, { ...meta, name: wanted, createdAt: Date.now() }, shape, version)}\n${rest}`,
      );
      this.#seen.written(copyId, written);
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
      this.#seen.gone(id);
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
