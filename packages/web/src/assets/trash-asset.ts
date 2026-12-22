/**
 * Moving a file the user deleted from the library to the system's trash. The move happens at
 * once: the program cannot take it back from the trash, so the confirmation of the dialog is the
 * only guard. A file that cannot be moved (an export is reading it, another program holds it) is
 * kept and counts as there still.
 */

import { IpcCallError, call } from '../ipc.ts';
import { forgetAsset, refreshAssets } from './asset-catalogue.ts';

/** What is told when `error` kept a file from going to the trash. */
function problemOf(name: string, error: unknown): string {
  if (error instanceof IpcCallError && error.code === 'NOT_FOUND') {
    return `“${name}” was already gone from the library.`;
  }
  return notMoved(name, error instanceof IpcCallError && error.code === 'IN_USE');
}

/** What is told of the file `name` that stayed because it could not go to the trash. */
export function notMoved(name: string, inUse: boolean): string {
  if (inUse) {
    return `Could not move “${name}” to the trash: it is in use (an export may be reading it). It is kept.`;
  }
  return `Could not move “${name}” to the trash. It is kept.`;
}

/** One text of all the `problems` that kept files from going to the trash; null for none. */
export function notMovedText(problems: readonly string[]): string | null {
  const [first] = problems;
  if (first === undefined || problems.length === 1) return first ?? null;
  return `${problems.length} files could not be moved. The first: ${first}`;
}

/**
 * Moves the file `sha256` (named `name`) to the trash and updates the library; resolves to null
 * when it is moved, else to what to tell the user. Never rejects.
 */
export async function trashAsset(sha256: string, name: string): Promise<string | null> {
  let problem: string | null = null;
  try {
    await call('assets.trash', { sha256 });
  } catch (error) {
    problem = problemOf(name, error);
  }
  // A file moved is gone from the library, whatever a listing begun before it says.
  if (problem === null) forgetAsset(sha256);
  await refreshAssets();
  return problem;
}
