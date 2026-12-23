import type { Dirent } from 'node:fs';
import path from 'node:path';
import { dataPaths } from '../data-dir.ts';
import { asideOriginal } from '../fs/aside.ts';
import { atomicTemporaryTarget } from '../fs/atomic-write.ts';
import { PORTABLE_SETTINGS_FILE } from '../settings/store.ts';

const WRITE_CHECK = '.ord-write-check-';

const { root: _, ...folders } = dataPaths('');
const OWN_FOLDERS: ReadonlySet<string> = new Set(
  Object.values(folders).map((folder) => path.basename(folder)),
);
const OWN_FILES: ReadonlySet<string> = new Set([PORTABLE_SETTINGS_FILE]);

export function writeCheckName(id: string): string {
  return `${WRITE_CHECK}${id}`;
}

/**
 * The name the application gives this entry of a library folder, null when the entry is not the
 * application's. Only what this names is ever moved or removed with a library.
 */
export function ownName(
  entry: Pick<Dirent, 'name' | 'isFile' | 'isDirectory'>,
  ignoresCase: boolean,
): string | null {
  const name = ignoresCase ? entry.name.toLowerCase() : entry.name;
  if (OWN_FOLDERS.has(name)) return entry.isFile() ? null : name;
  if (entry.isDirectory()) return null;
  const written = atomicTemporaryTarget(name) ?? name;
  const own = OWN_FILES.has(asideOriginal(written) ?? written) || name.startsWith(WRITE_CHECK);
  return own ? name : null;
}
