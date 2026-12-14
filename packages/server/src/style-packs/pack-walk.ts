/**
 * The files of an unpacked style pack, the one way every reader of such a folder walks it: the
 * plain files at its top and those of `images/` and `fonts/`, by the name a pack gives them. A
 * pack folder is one the application made itself (an installed pack, a draft), so nothing else
 * is in it; links are not followed.
 */

import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

/** The names of the files of the pack folder `root` (`style.json` among them). */
export async function packFileNames(root: string): Promise<string[]> {
  const names: string[] = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (entry.isFile()) names.push(entry.name);
    else if (entry.isDirectory() && (entry.name === 'images' || entry.name === 'fonts')) {
      for (const inner of await readdir(path.join(root, entry.name), { withFileTypes: true })) {
        if (inner.isFile()) names.push(`${entry.name}/${inner.name}`);
      }
    }
  }
  return names;
}

/** The files of the pack folder `root` with their content, by name. */
export async function readPackFiles(root: string): Promise<Map<string, Uint8Array>> {
  const files = new Map<string, Uint8Array>();
  for (const name of await packFileNames(root)) {
    files.set(name, await readFile(path.join(root, ...name.split('/'))));
  }
  return files;
}
