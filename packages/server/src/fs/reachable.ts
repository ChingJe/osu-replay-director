import { lstat } from 'node:fs/promises';
import path from 'node:path';
import { unreachable } from './failures.ts';
import { isFolder } from './is-folder.ts';

/** Whether `place` is a link itself: one that was not found leads to what is not there now. */
export async function isLink(place: string): Promise<boolean> {
  return (await lstat(place).catch(() => null))?.isSymbolicLink() === true;
}

/**
 * For a file or folder `place` that was not found: throws when it may only be out of reach (what
 * holds it is not there either, or it is a link to a folder that is not there), so that what a
 * drive that was taken out holds is never taken for deleted. `what` and `done` word the error.
 */
export async function requireReachable(place: string, what: string, done: string): Promise<void> {
  const holder = (await isLink(place)) ? place : path.dirname(place);
  if (!(await isFolder(holder))) throw unreachable(what, done);
}

/** {@link requireReachable} for a file that was listed in a folder, which may itself be gone or out of reach (`what`). */
export async function requireFileReachable(
  file: string,
  what: string,
  done: string,
): Promise<void> {
  if (await isLink(file)) throw unreachable(`The file ${path.basename(file)}`, done);
  await requireReachable(path.dirname(file), what, done);
}
