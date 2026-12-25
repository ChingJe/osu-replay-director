// The import scratch folder and its recovery after a crash. A work folder's name holds the pid of
// its import: one whose process still runs is never touched, and other names are left alone.
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { DataPaths } from '../data-dir.ts';
import { foldName } from '@ord/core';
import { moveWithRetry } from './move.ts';

export type LibraryDirName = 'songs' | 'skins';

const WORK_DIR_PATTERN =
  /^ord-import-([1-9][0-9]*)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isWorkDir(name: string): boolean {
  return WORK_DIR_PATTERN.test(name);
}

const PARKED_DIR = 'previous';

/**
 * What is parked in a marked folder was replaced for good: it must not come back once the user
 * deletes what replaced it.
 */
const DONE_MARK = 'done';

export function newWorkDir(paths: DataPaths): string {
  return path.join(paths.scratch, `ord-import-${process.pid}-${randomUUID()}`);
}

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
 * Must run at startup, after the library folders exist and before loading: restores the parked data
 * of every work folder whose process is gone (unless its import was done with it), then removes it.
 * A folder that cannot be restored or removed is kept for a later start and stops nothing.
 */
export async function recoverScratch(
  paths: DataPaths,
  warn: (message: string, error: unknown) => void,
): Promise<void> {
  if (!existsSync(paths.scratch)) return;
  for (const name of await readdir(paths.scratch)) {
    const match = WORK_DIR_PATTERN.exec(name);
    // A process id can be reused after a crash; such a leftover folder is then only kept until a
    // later start.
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
