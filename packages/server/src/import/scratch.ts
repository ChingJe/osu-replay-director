/**
 * The import scratch folder (`DataPaths.scratch`) and its recovery after a
 * crash.
 *
 * Every import works in its own folder named `ord-import-<pid>-<uuid>`, where
 * `<pid>` is the id of the process doing the import. The name doubles as a
 * lock: a folder whose process is still running belongs to an import in
 * progress (possibly in another instance of the application) and is never
 * touched. A folder whose process is gone was left behind by a crash; any
 * replaced data parked in it is put back, then it is removed. Entries that do
 * not follow the naming pattern were not created by this application and are
 * left alone.
 *
 * A process id can be reused by an unrelated process after a crash; such a
 * leftover folder is then merely kept until a later start.
 */
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { DataPaths } from '../data-dir.ts';
import { foldName } from '@ord/core';
import { moveWithRetry } from './move.ts';

/** The two library folders an import can write to. */
export type LibraryDirName = 'songs' | 'skins';

const WORK_DIR_PATTERN =
  /^ord-import-([1-9][0-9]*)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Name of the folder, inside a work folder, where replaced data is parked. */
const PARKED_DIR = 'previous';

/**
 * The file that marks a work folder as done with, when it could not be removed: what is parked in
 * it was replaced for good, and must not come back once the user deletes what replaced it.
 */
const DONE_MARK = 'done';

/** A fresh work folder path for an import run by this process. */
export function newWorkDir(paths: DataPaths): string {
  return path.join(paths.scratch, `ord-import-${process.pid}-${randomUUID()}`);
}

/** Where `library/<name>` is parked while an import inside `workDir` replaces it. */
export function parkedPath(workDir: string, library: LibraryDirName, name: string): string {
  return path.join(workDir, PARKED_DIR, library, name);
}

/** True when a process with this id is running (also when it belongs to another user). */
function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * The entries of `dir` whose names fold to the same string as `name` (see
 * `foldName`): on a case-sensitive file system an id can exist in several
 * spellings; the library treats them as one.
 */
export async function nameVariants(dir: string, name: string): Promise<string[]> {
  if (!existsSync(dir)) return [];
  const folded = foldName(name);
  return (await readdir(dir)).filter((entry) => foldName(entry) === folded).sort();
}

/**
 * Puts back data that an interrupted import had parked in `workDir` but not
 * yet replaced: an entry is restored unless the library already has an entry
 * with the same (folded) name. Rejects when one could not be moved, after trying the others.
 */
async function restoreParkedData(paths: DataPaths, workDir: string): Promise<void> {
  const failures: unknown[] = [];
  for (const library of ['songs', 'skins'] satisfies LibraryDirName[]) {
    const parkedLibrary = path.join(workDir, PARKED_DIR, library);
    if (!existsSync(parkedLibrary)) continue;
    for (const name of await readdir(parkedLibrary)) {
      if ((await nameVariants(paths[library], name)).length > 0) continue;
      try {
        await moveWithRetry(path.join(parkedLibrary, name), path.join(paths[library], name));
      } catch (error) {
        failures.push(error);
      }
    }
  }
  if (failures.length > 0) throw new AggregateError(failures, 'Parked data could not be moved.');
}

/**
 * Removes a work folder that is done with. One that cannot be removed is marked ({@link DONE_MARK})
 * and logged, and tried again by a later start.
 */
export async function removeWorkDir(
  workDir: string,
  warn: (message: string, error: unknown) => void,
): Promise<void> {
  try {
    await rm(workDir, { recursive: true, force: true });
  } catch (error) {
    warn(`The work folder ${workDir} of an import could not be removed.`, error);
    await writeFile(path.join(workDir, DONE_MARK), '').catch((markError: unknown) => {
      if (existsSync(workDir)) warn(`The work folder ${workDir} could not be marked.`, markError);
    });
  }
}

/**
 * Recovers from imports interrupted by a crash: for every work folder whose
 * process is no longer running, restores its parked data (unless the import was done with it) and
 * removes it.
 * Must run at startup, after the library folders exist and before loading.
 * A folder whose data could not be put back is kept with it for a later start;
 * neither that nor a folder that cannot be removed keeps the library from opening.
 */
export async function recoverScratch(
  paths: DataPaths,
  warn: (message: string, error: unknown) => void,
): Promise<void> {
  if (!existsSync(paths.scratch)) return;
  for (const name of await readdir(paths.scratch)) {
    const match = WORK_DIR_PATTERN.exec(name);
    if (!match || isProcessAlive(Number(match[1]))) continue;
    const workDir = path.join(paths.scratch, name);
    try {
      if (!existsSync(path.join(workDir, DONE_MARK))) await restoreParkedData(paths, workDir);
    } catch (error) {
      warn(`What an interrupted import had moved to ${workDir} could not be put back.`, error);
      continue;
    }
    await removeWorkDir(workDir, warn);
  }
}
