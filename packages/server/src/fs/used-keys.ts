/** Reading which media files a stored file names, for telling what is in use. */

import path from 'node:path';
import { OrdError } from '../errors.ts';
import { asideOriginal } from './aside.ts';
import { filesystemFailure } from './failures.ts';
import { scanHashesIfThere } from './hash-scan.ts';

/** The keys that the file `name` holds. */
export interface NamedKeys {
  readonly name: string;
  readonly keys: ReadonlySet<string>;
}

/** The end of the name a version 1 file is kept under when it is written in the current format. */
export const V1_BACKUP_SUFFIX = '.v1-backup';

/** The name of the project or layout preset file that `name` is a copy kept of; null for any other name. */
export function copiedFrom(name: string): string | null {
  return name.endsWith(V1_BACKUP_SUFFIX)
    ? name.slice(0, -V1_BACKUP_SUFFIX.length)
    : asideOriginal(name);
}

const UNKNOWN = 'which media files are in use is not known';

/** What the user is told when `file` cannot be read; `where` names its folder. */
export function unreadUses(file: string, where: string, error: unknown): OrdError {
  const name = path.basename(file);
  const named = `The file ${name} in ${where}`;
  const failure = filesystemFailure(error, UNKNOWN, 'read', { file: named, place: named });
  if (failure !== null && failure.code !== 'WRITE_FAILED') return failure;
  const orMove =
    copiedFrom(name) === null ? '' : ', or move it to another folder if you no longer need it';
  return new OrdError(
    failure?.code ?? 'IN_USE',
    `${failure?.message ?? `${named} could not be read; ${UNKNOWN}.`} Allow the app to read it${orMove}, then try again.`,
    error,
  );
}

/** Adds the keys `file` holds to `keys`; `whenGone` as in {@link scanHashesIfThere}. */
export async function scanUses(
  file: string,
  keys: Set<string>,
  where: string,
  whenGone: () => Promise<void>,
): Promise<void> {
  try {
    await scanHashesIfThere(file, keys, whenGone);
  } catch (error) {
    throw error instanceof OrdError ? error : unreadUses(file, where, error);
  }
}

/** What each of the files `names` of `folder` holds, by name; throws when one cannot be read. */
export async function keysByName(
  folder: string,
  names: readonly string[],
  scan: (file: string, keys: Set<string>) => Promise<void>,
): Promise<NamedKeys[]> {
  const found: NamedKeys[] = [];
  for (const name of [...names].sort()) {
    const keys = new Set<string>();
    await scan(path.join(folder, name), keys);
    found.push({ name, keys });
  }
  return found;
}
