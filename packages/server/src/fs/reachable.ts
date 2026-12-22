import { lstat } from 'node:fs/promises';
import path from 'node:path';
import { unreachable } from './failures.ts';
import { isFolder } from './is-folder.ts';

/**
 * For a file or folder `place` that was not found: throws when it may only be out of reach (what
 * holds it is not there either, or it is a link to a folder that is not there), so that what a
 * drive that was taken out holds is never taken for deleted. `what` and `done` word the error.
 */
export async function requireReachable(place: string, what: string, done: string): Promise<void> {
  const info = await lstat(place).catch(() => null);
  const holder = info?.isSymbolicLink() === true ? place : path.dirname(place);
  if (!(await isFolder(holder))) throw unreachable(what, done);
}
