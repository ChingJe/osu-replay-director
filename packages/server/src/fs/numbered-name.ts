import { open } from 'node:fs/promises';
import path from 'node:path';
import { fittingName } from './fitting-name.ts';

/** Most numbered names tried before giving up (a folder full of `title (n).mp4`). */
export const MAX_NAME_ATTEMPTS = 10_000;

/** `name`, then `name (2)`, `name (3)`, … */
export function numberedName(name: string, attempt: number): string {
  return attempt === 1 ? name : `${name} (${attempt})`;
}

/** Makes an empty file of the first free numbered name, never touching one that is there; resolves to its path. */
export async function reserveNumberedFile(
  folder: string,
  name: string,
  extension: string,
): Promise<string> {
  for (let attempt = 1; attempt <= MAX_NAME_ATTEMPTS; attempt++) {
    const file = path.join(folder, fittingName(name, numberedName('', attempt) + extension));
    try {
      await (await open(file, 'wx')).close();
      return file;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  throw new Error(`No free file name for "${name}" in ${folder}.`);
}
