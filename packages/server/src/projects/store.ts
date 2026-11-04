/**
 * The studio's projects, one file each in the library's `projects` folder. A file is named by
 * the SHA-256 of its project's key (a key holds characters a file name cannot), and its text is
 * one JSON object whose first line holds everything but the project itself:
 *
 *     {"format":"…","version":1,"key":"…","meta":{…},"project":
 *     <the project, compact JSON>}
 *
 * so that listing the projects reads one short line of each file, however large the projects
 * are. Writes replace a file at once (never half written). A file that cannot be read as a
 * project is set aside as `<name>.damaged` when its project is opened, so that it affects no
 * other project and a new project can take its place.
 */

import { createHash } from 'node:crypto';
import type { Stats } from 'node:fs';
import { mkdir, open, readFile, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  MAX_PROJECT_BYTES,
  MAX_PROJECT_TEXT,
  PROJECT_FORMAT,
  isMd5Hex,
  isProjectKey,
} from '@ord/core';
import type { ProjectMeta, ProjectSummary, StoredProject } from '@ord/core';
import { setAside } from '../aside.ts';
import { atomicTemporaryTarget, writeFileAtomic } from '../atomic-write.ts';
import { OrdError } from '../errors.ts';
import { scanHashes } from '../hash-scan.ts';
import { isRecord } from '../json-guards.ts';
import type { TrashItem } from '../library/delete-items.ts';
import { WriteTracker } from '../write-tracker.ts';

/** The project file format's version; a file of another version is not read. */
const PROJECT_VERSION = 1;

/** The first line of a project file is at most this long, bytes. */
const HEADER_BYTES = 16 * 1024;

const FILE = /^([0-9a-f]{32})\.json$/;

/** The id (the name of the file without `.json`) of the project with `key`. */
export function projectIdOf(key: string): string {
  return createHash('sha256').update(key, 'utf-8').digest('hex').slice(0, 32);
}

/** The file text of a project: the header on the first line, then the project. */
export function projectFileText(key: string, meta: ProjectMeta, project: unknown): string {
  const header = JSON.stringify({ format: PROJECT_FORMAT, version: PROJECT_VERSION, key, meta });
  // The header without its closing brace, to which the project is added as the last field.
  return `${header.slice(0, -1)},"project":\n${JSON.stringify(project)}}\n`;
}

/** `meta` as the page gave it, cut and checked; BAD_REQUEST when it is not a project's meta. */
export function checkedMeta(meta: unknown): ProjectMeta {
  if (
    !isRecord(meta) ||
    typeof meta.title !== 'string' ||
    typeof meta.subtitle !== 'string' ||
    !(meta.beatmapMd5 === null || isMd5Hex(meta.beatmapMd5))
  ) {
    throw new OrdError('BAD_REQUEST', 'That project is not described properly.');
  }
  return {
    title: meta.title.slice(0, MAX_PROJECT_TEXT),
    subtitle: meta.subtitle.slice(0, MAX_PROJECT_TEXT),
    beatmapMd5: meta.beatmapMd5,
  };
}

interface Header {
  key: string;
  meta: ProjectMeta;
}

/** The header `value` holds; null when it is not a project file's. */
function headerOf(value: unknown): Header | null {
  if (!isRecord(value) || value.format !== PROJECT_FORMAT || value.version !== PROJECT_VERSION) {
    return null;
  }
  if (!isProjectKey(value.key)) return null;
  try {
    return { key: value.key, meta: checkedMeta(value.meta) };
  } catch {
    return null;
  }
}

/** The first line of the file `file`, parsed as a header; null when it cannot be. */
async function readHeader(file: string): Promise<Header | null> {
  const handle = await open(file, 'r');
  try {
    const buffer = Buffer.alloc(HEADER_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, HEADER_BYTES, 0);
    const text = buffer.subarray(0, bytesRead).toString('utf-8');
    const end = text.indexOf('\n');
    if (end < 0) return null;
    const line = text.slice(0, end);
    if (!line.endsWith(',"project":')) return null;
    try {
      return headerOf(JSON.parse(`${line.slice(0, -'"project":'.length)}"project":null}`));
    } catch {
      return null;
    }
  } finally {
    await handle.close();
  }
}

/** The error a failed write gives: what the page tells the user. */
function writeError(error: unknown): unknown {
  const code = (error as NodeJS.ErrnoException).code;
  if (code === 'ENOSPC') {
    return new OrdError(
      'NO_SPACE',
      'The drive ran out of space; the project was not saved.',
      error,
    );
  }
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
    return new OrdError(
      'WRITE_FAILED',
      'The library cannot be written to (permission denied or a read-only folder).',
      error,
    );
  }
  return error;
}

export class ProjectStore {
  readonly #folder: () => string;
  readonly #warn: (message: string, error?: unknown) => void;
  readonly #writes = new WriteTracker();

  /** `folder` gives the folder (in the library's, which can move). */
  constructor(folder: () => string, warn: (message: string, error?: unknown) => void) {
    this.#folder = folder;
    this.#warn = warn;
  }

  #file(id: string): string {
    return path.join(this.#folder(), `${id}.json`);
  }

  async #ids(): Promise<string[]> {
    let names: string[];
    try {
      names = await readdir(this.#folder());
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    return names.flatMap((name) => FILE.exec(name)?.[1] ?? []);
  }

  /** Every project, the most recently saved first; a file that cannot be read is listed damaged. */
  async list(): Promise<ProjectSummary[]> {
    const summaries = await Promise.all(
      (await this.#ids()).map(async (id): Promise<ProjectSummary | null> => {
        const file = this.#file(id);
        let info: Stats | undefined;
        let header: Header | null = null;
        try {
          info = await stat(file);
          if (!info.isFile()) return null;
          header = await readHeader(file);
        } catch (error) {
          // Deleted meanwhile: it is not a project any more.
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
          this.#warn(`The project file ${id} cannot be read.`, error);
        }
        if (info === undefined) return null;
        return {
          id,
          key: header?.key ?? null,
          kind: header === null ? null : header.key.startsWith('auto:') ? 'auto' : 'replay',
          title: header?.meta.title ?? '(unreadable project)',
          subtitle: header?.meta.subtitle ?? '',
          beatmapMd5: header?.meta.beatmapMd5 ?? null,
          modifiedAt: Math.floor(info.mtimeMs),
          bytes: info.size,
          damaged: header === null || projectIdOf(header.key) !== id,
        };
      }),
    );
    return summaries
      .filter((entry) => entry !== null)
      .sort((a, b) => b.modifiedAt - a.modifiedAt || (a.id < b.id ? -1 : 1));
  }

  /** The project of `key`; a file that cannot be read is set aside and answered as damaged. */
  async get(key: string, peek = false): Promise<StoredProject> {
    const id = projectIdOf(key);
    const file = this.#file(id);
    let modifiedAt: number;
    let text: string;
    try {
      const info = await stat(file);
      if (!info.isFile()) return { status: 'missing' };
      modifiedAt = Math.floor(info.mtimeMs);
      if (info.size > MAX_PROJECT_BYTES * 2) return this.#damaged(file, 'it is too large', peek);
      text = await readFile(file, 'utf-8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { status: 'missing' };
      throw error;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return this.#damaged(file, 'it is not JSON', peek);
    }
    const header = headerOf(parsed);
    if (header === null || header.key !== key || !isRecord(parsed) || !('project' in parsed)) {
      return this.#damaged(file, 'it is not the project it is named for', peek);
    }
    return { status: 'ok', project: parsed.project, meta: header.meta, modifiedAt };
  }

  /**
   * A file that cannot be read as a project: set aside, unless the reader only peeks (a window
   * that must change nothing).
   */
  async #damaged(file: string, why: string, peek: boolean): Promise<StoredProject> {
    if (peek) return { status: 'damaged' };
    try {
      const aside = await setAside(file);
      this.#warn(
        `The project file ${path.basename(file)} was set aside as ${path.basename(aside)}: ${why}.`,
      );
    } catch (error) {
      this.#warn(`The project file ${path.basename(file)} cannot be read (${why}).`, error);
    }
    return { status: 'damaged' };
  }

  /**
   * Sets the file of the project `key` aside (the page found it unusable): the name it was kept
   * under, or null when there is no file.
   */
  async setAside(key: string): Promise<string | null> {
    const file = this.#file(projectIdOf(key));
    try {
      return path.basename(await setAside(file));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  /**
   * The key of the project file `id`; null when there is no such file or its first line cannot
   * be read.
   */
  async keyOf(id: string): Promise<string | null> {
    try {
      const header = await readHeader(this.#file(id));
      return header !== null && projectIdOf(header.key) === id ? header.key : null;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  /** Writes `project` under `key`, replacing the one there. */
  async save(key: string, meta: ProjectMeta, project: unknown): Promise<void> {
    const text = projectFileText(key, meta, project);
    if (Buffer.byteLength(text, 'utf-8') > MAX_PROJECT_BYTES) {
      throw new OrdError('BAD_REQUEST', 'That project is larger than a project may be.');
    }
    try {
      await this.#writes.track(async () => {
        await mkdir(this.#folder(), { recursive: true });
        await writeFileAtomic(this.#file(projectIdOf(key)), text);
      });
    } catch (error) {
      throw writeError(error);
    }
  }

  /** Moves the project file `id` to the trash; NOT_FOUND when there is none. */
  async delete(id: string, trash: TrashItem): Promise<void> {
    if (!(await this.#ids()).includes(id)) {
      throw new OrdError('NOT_FOUND', 'That project is not there.');
    }
    await trash(this.#file(id));
  }

  /** Resolves once the writes asked for so far have ended. */
  idle(): Promise<void> {
    return this.#writes.idle();
  }

  /** Removes the temporary files of writes that a crash left, when older than `maxAgeMs`. */
  async removeStaleTemporaries(now: number, maxAgeMs: number): Promise<void> {
    let names: string[];
    try {
      names = await readdir(this.#folder());
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    for (const name of names) {
      const target = atomicTemporaryTarget(name);
      if (target === null || !FILE.test(target)) continue;
      const file = path.join(this.#folder(), name);
      const info = await stat(file).catch(() => null);
      if (info?.isFile() === true && info.mtimeMs < now - maxAgeMs) await rm(file, { force: true });
    }
  }

  /**
   * Every SHA-256 the project files hold, read as text: the files the projects use, those of
   * projects this version cannot read included. Throws when a file cannot be read, so that
   * nothing is taken as unused because of it.
   */
  async hashes(): Promise<Set<string>> {
    const hashes = new Set<string>();
    for (const id of await this.#ids()) {
      try {
        await scanHashes(this.#file(id), hashes);
      } catch (error) {
        // A project deleted meanwhile uses nothing.
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
        throw error;
      }
    }
    return hashes;
  }
}
