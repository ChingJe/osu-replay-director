/**
 * What the page applied last of a look, for each folder and project, kept beside the drafts
 * (`style-drafts/applied/`) so that, after the program was closed, the same folder opened in the
 * same project names it again: the page merges a new version of the look against the version it
 * applied last, and that version's `layout.json` is nowhere else once the program is closed.
 *
 * A record is small (a `layout.json` is at most 256 KB, and is a few KB in practice) and holds no
 * path: its file is named by a hash of the folder's real path and the project's id. It moves
 * with the library because it is a file of the library, and it is cleaned with the drafts (see
 * `style-packs/draft-sweep.ts`): when the project is gone, or names none of the drafts the record
 * was made for, for seven days.
 */

import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { draftHashOf, isProjectId } from '@ord/core';
import { writeFileAtomic } from '../fs/atomic-write.ts';

/** The folder of the records, inside the folder of drafts. */
const APPLIED_FOLDER = 'applied';

/**
 * The version of a look that the page applied last: the text of its `layout.json`, the draft id
 * of each place it was made of, and the places the link has given the project a track for (a
 * link gives the track of a place once only, also after the program was closed).
 */
export interface AppliedLook {
  number: number;
  sha256: string;
  layout: string;
  styles: Record<string, string>;
  given: string[];
}

/** What a record holds: the version applied, and the drafts (16 hex digits of each id) it was made of. */
export interface AppliedRecord extends AppliedLook {
  /** The hashes of the drafts of the places of that version: what a project that still uses it names. */
  drafts: string[];
}

/** Starts what is hashed, so that nothing else hashed in the application can make the same bytes. */
const HASH_DOMAIN = 'osu-replay-director style folder 1\0';

/** The hash of the folder `root` (its real path): what its records are named by. SHA-256, hex. */
function folderHash(root: string): string {
  return createHash('sha256').update(HASH_DOMAIN).update(root, 'utf-8').digest('hex');
}

const FILE_NAME = /^([0-9a-f]{64})\.([0-9a-z]{12})\.json$/;

/** The project and the folder a record's file name says; null for any other name. */
export function appliedFileParts(name: string): { folder: string; project: string } | null {
  const match = FILE_NAME.exec(name);
  return match === null ? null : { folder: match[1]!, project: match[2]! };
}

/** Whether `value` is the name of a place of a look folder (`styles/combo`, `cards/results`, `thumbnail`). */
const isPlace = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 64 && !/[\\:]/.test(value);

/** Whether `value` is the id of a draft. */
const isDraftId = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 128 && draftHashOf(value) !== null;

/** The shape of a record read from a file: anything else is no record. */
function recordOf(value: unknown): AppliedRecord | null {
  if (typeof value !== 'object' || value === null) return null;
  const { number, sha256, layout, drafts, styles, given } = value as Record<string, unknown>;
  if (!Number.isSafeInteger(number) || (number as number) < 1) return null;
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) return null;
  if (typeof layout !== 'string' || layout.length > 1024 * 1024) return null;
  if (!Array.isArray(drafts) || drafts.length > 64) return null;
  if (!drafts.every((hash) => typeof hash === 'string' && /^[0-9a-f]{16}$/.test(hash))) return null;
  if (typeof styles !== 'object' || styles === null || Array.isArray(styles)) return null;
  const places = Object.entries(styles);
  if (places.length > 64 || !places.every(([place, id]) => isPlace(place) && isDraftId(id))) {
    return null;
  }
  if (!Array.isArray(given) || given.length > 64 || !given.every(isPlace)) return null;
  // The hash is of the bytes of layout.json, which may have begun with a byte order mark the text lacks.
  const hashOf = (text: string): string => createHash('sha256').update(text, 'utf-8').digest('hex');
  if (hashOf(layout) !== sha256 && hashOf(`\uFEFF${layout}`) !== sha256) return null;
  return {
    number: number as number,
    sha256,
    layout,
    drafts: drafts as string[],
    styles: styles as Record<string, string>,
    given: given as string[],
  };
}

/** Parses the text of a record's file; null when it is none. */
export function parseAppliedRecord(text: string): AppliedRecord | null {
  try {
    return recordOf(JSON.parse(text));
  } catch {
    return null;
  }
}

export interface AppliedStoreOptions {
  /** The folder of drafts (`DataPaths.styleDrafts`); the records go in a folder of it. */
  folder(): string;
  warn(message: string, error?: unknown): void;
}

export class AppliedStore {
  readonly #options: AppliedStoreOptions;

  constructor(options: AppliedStoreOptions) {
    this.#options = options;
  }

  /** The folder the records are in. */
  get folder(): string {
    return path.join(this.#options.folder(), APPLIED_FOLDER);
  }

  #file(root: string, project: string): string {
    if (!isProjectId(project)) throw new Error('Not a project id.');
    return path.join(this.folder, `${folderHash(root)}.${project}.json`);
  }

  /** What was applied last in `project` of the look folder `root`; null when there is no record (or it is damaged). */
  async read(root: string, project: string): Promise<AppliedRecord | null> {
    try {
      return parseAppliedRecord(await readFile(this.#file(root, project), 'utf-8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.#options.warn('What a look applied last could not be read.', error);
      }
      return null;
    }
  }

  /** Keeps `record`; never throws. False when it could not be kept (the caller writes it again later). */
  async write(root: string, project: string, record: AppliedRecord): Promise<boolean> {
    try {
      await mkdir(this.folder, { recursive: true });
      await writeFileAtomic(this.#file(root, project), JSON.stringify(record));
      return true;
    } catch (error) {
      this.#options.warn('What a look applied last could not be kept.', error);
      return false;
    }
  }

  /** The names of the files of the records (none while the folder is not there). */
  async names(): Promise<string[]> {
    try {
      return (await readdir(this.folder)).filter((name) => appliedFileParts(name) !== null);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
  }

  /** Removes the record file `name`. */
  async remove(name: string): Promise<void> {
    await rm(path.join(this.folder, name), { force: true });
  }
}
