/**
 * Cleaning the folder of drafts (`style-packs/drafts.ts`) and the records of what the page
 * applied last (`applied-store.ts`). A draft is named in files this program does not read the
 * shape of (a project, a layout preset, a queued export, a backup of one, a damaged file), so
 * what names one is found by reading those files as text for the ids of drafts. The rules of
 * what is marked and what is deleted are at `sweepStyles` and `sweepApplied`.
 */

import type { Dirent } from 'node:fs';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { draftHashOf, draftHashesIn } from '@ord/core';
import { scanHashesIfThere } from '../fs/hash-scan.ts';
import { requireFileReachable, requireReachable } from '../fs/reachable.ts';
import { appliedFileParts, parseAppliedRecord } from './applied-store.ts';
import type { AppliedStore } from './applied-store.ts';
import { SCRATCH_PREFIX } from '../style-packs/store.ts';
import { packIdIn } from '../style-packs/drafts.ts';
import type { DraftStore } from '../style-packs/drafts.ts';

/** How long a draft that nothing names is kept, ms. */
export const UNUSED_KEPT_MS = 7 * 24 * 60 * 60 * 1000;
/** How old what a crash left in the folder must be before it is removed, ms. */
const STALE_MS = 60 * 60 * 1000;
/** The end of the name of the mark of a draft that nothing names. */
const MARK_SUFFIX = '.unused';

export interface SweepOptions {
  drafts: DraftStore;
  /** The folders whose files name drafts (the projects, the layout presets), read through, backups and damaged files included. */
  scanFolders: readonly string[];
  /** The single files that name drafts (the export queue's); a file that is not there names none. */
  scanFiles(): Promise<readonly string[]>;
  /** What the page applied last of looks; with `projectFile`, those no project uses any more are cleaned too. */
  applied?: AppliedStore;
  /** The file of the project `id` (`<id>.json`). */
  projectFile?: (id: string) => string;
  /** The time now, ms. */
  now: number;
  warn(message: string, error?: unknown): void;
}

/** What a round did. */
export interface SweepResult {
  /** A file could not be read: nothing was marked or deleted. */
  stopped: boolean;
  marked: number;
  unmarked: number;
  deleted: number;
}

const PLACE = 'A folder that may name drafts';
const NOT_CLEANED = 'nothing was cleaned';

/** Adds the drafts `file` names to `named`. */
const scanDrafts = (
  file: string,
  named: Set<string>,
  reachable = requireFileReachable,
): Promise<void> =>
  scanHashesIfThere(file, named, () => reachable(file, PLACE, NOT_CLEANED), draftHashesIn);

/** Every file below `folder` (one that was never made holds none); a failure to list or read throws. */
async function filesBelow(folder: string): Promise<string[]> {
  let entries: Dirent[];
  try {
    entries = await readdir(folder, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    await requireReachable(folder, PLACE, NOT_CLEANED);
    return [];
  }
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) files.push(...(await filesBelow(full)));
    else files.push(full);
  }
  return files;
}

/** The hashes of the drafts named by the files; throws when a file cannot be read. */
async function namedDrafts(options: SweepOptions): Promise<Set<string>> {
  const named = new Set<string>();
  for (const folder of options.scanFolders) {
    for (const file of await filesBelow(folder)) await scanDrafts(file, named);
  }
  for (const file of await options.scanFiles()) await scanDrafts(file, named, requireReachable);
  return named;
}

/** When the mark `file` was made, ms; null when it is not there or says nothing readable. */
async function markedAt(file: string): Promise<number | null> {
  try {
    const time = Number((await readFile(file, 'utf-8')).trim());
    return Number.isFinite(time) ? time : null;
  } catch {
    return null;
  }
}

/** Removes the half-made folders and files a crash left in `folder`, once they are old. */
async function removeStale(folder: string, now: number): Promise<void> {
  for (const name of await readdir(folder)) {
    if (!name.startsWith(SCRATCH_PREFIX)) continue;
    const file = path.join(folder, name);
    const age =
      now -
      (await stat(file).then(
        (info) => info.mtimeMs,
        () => now,
      ));
    if (age > STALE_MS) await rm(file, { recursive: true, force: true });
  }
}

/** One round of cleaning. Never throws: what goes wrong is said and ends the round. */
export async function sweepDrafts(options: SweepOptions): Promise<SweepResult> {
  const result: SweepResult = { stopped: false, marked: 0, unmarked: 0, deleted: 0 };
  await sweepStyles(options, result);
  await sweepApplied(options, result);
  return result;
}

/**
 * Marks and deletes the records of what was applied last that no project uses, the same way as
 * the drafts (`sweepStyles`): a record that its project does not use (the project is gone, or
 * names none of the drafts the record was made for) is marked, and deleted when it is still
 * unused seven days later.
 */
async function sweepApplied(options: SweepOptions, result: SweepResult): Promise<void> {
  const { applied, projectFile, now } = options;
  if (applied === undefined || projectFile === undefined) return;
  try {
    for (const name of await applied.names()) {
      const parts = appliedFileParts(name)!;
      const file = path.join(applied.folder, name);
      const record = parseAppliedRecord(await readFile(file, 'utf-8'));
      // A damaged record says nothing a later merge could use: it goes like an unused one.
      let used = false;
      if (record !== null) {
        const named = new Set<string>();
        await scanDrafts(projectFile(parts.project), named);
        used = record.drafts.some((hash) => named.has(hash));
      }
      const mark = `${file}${MARK_SUFFIX}`;
      if (used) {
        if (await exists(mark)) {
          await rm(mark, { force: true });
          result.unmarked += 1;
        }
        continue;
      }
      const since = await markedAt(mark);
      if (since === null) {
        await writeFile(mark, String(now));
        result.marked += 1;
      } else if (now - since >= UNUSED_KEPT_MS) {
        await applied.remove(name);
        await rm(mark, { force: true });
        result.deleted += 1;
      }
    }
  } catch (error) {
    result.stopped = true;
    options.warn('The records of applied looks were not cleaned: a file could not be read.', error);
  }
}

/**
 * One round over the drafts. Nothing is deleted on a doubt:
 *
 * - one file that cannot be read ends the round, whatever else was found;
 * - a draft nothing names is only marked at first (`<sha256>.unused`, holding the time); it is
 *   deleted when it is still named by nothing seven days later, and a draft that is named again
 *   loses its mark;
 * - a draft this run kept or served is left alone;
 * - a draft whose `style.json` cannot be read is left as it is.
 *
 * Nothing is read, and nothing is made, for a library that has no drafts.
 */
async function sweepStyles(options: SweepOptions, result: SweepResult): Promise<void> {
  const { drafts, now } = options;
  try {
    const hashes = await drafts.hashes();
    if (hashes.length === 0) return;
    const named = await namedDrafts(options);
    await removeStale(drafts.folder, now).catch((error: unknown) =>
      options.warn('The folder of drafts could not be tidied.', error),
    );
    for (const sha256 of hashes) {
      const folder = drafts.directory(sha256);
      const id = await packIdIn(folder);
      const hash = id === null ? null : draftHashOf(id);
      // Not a draft this program can name: left as it is.
      if (hash === null) continue;
      const mark = path.join(drafts.folder, `${sha256}${MARK_SUFFIX}`);
      if (named.has(hash) || drafts.touched(sha256)) {
        if (await exists(mark)) {
          await rm(mark, { force: true });
          result.unmarked += 1;
        }
        continue;
      }
      const since = await markedAt(mark);
      if (since === null) {
        await mkdir(drafts.folder, { recursive: true });
        await writeFile(mark, String(now));
        result.marked += 1;
      } else if (now - since >= UNUSED_KEPT_MS) {
        // The file first: a read of the draft meanwhile would unpack a lost folder again from it.
        await rm(drafts.archiveFile(sha256), { force: true });
        await rm(folder, { recursive: true, force: true });
        await rm(mark, { force: true });
        result.deleted += 1;
      }
    }
  } catch (error) {
    result.stopped = true;
    options.warn(
      'The drafts were not cleaned: something that may name one could not be read.',
      error,
    );
  }
}

async function exists(file: string): Promise<boolean> {
  return stat(file).then(
    () => true,
    () => false,
  );
}
