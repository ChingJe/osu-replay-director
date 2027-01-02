// The files of a pack folder the application made (an installed pack, a draft): those at its top
// and in `images/` and `fonts/`, by the names the pack gives them. Links are not followed.

import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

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

export async function readPackFiles(root: string): Promise<Map<string, Uint8Array>> {
  const files = new Map<string, Uint8Array>();
  for (const name of await packFileNames(root)) {
    files.set(name, await readFile(path.join(root, ...name.split('/'))));
  }
  return files;
}
