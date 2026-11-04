/**
 * Setting aside a file the application cannot use, so that what the user might want to recover is
 * never overwritten: it is renamed to `<name>.damaged`, or `<name>.damaged-2`, `-3`, ... when an
 * earlier file was set aside already.
 */

import { rename, stat } from 'node:fs/promises';

/** Renames `file` to the first free `.damaged` name; resolves to that name. */
export async function setAside(file: string): Promise<string> {
  for (let n = 1; ; n++) {
    const target = n === 1 ? `${file}.damaged` : `${file}.damaged-${n}`;
    const taken = await stat(target).then(
      () => true,
      () => false,
    );
    if (!taken) {
      await rename(file, target);
      return target;
    }
  }
}
