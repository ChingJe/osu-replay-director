import { readdir } from 'node:fs/promises';
import { foldName } from '@ord/core';

/** Whether `dir` can be read now and holds nothing named `name` in any case. */
export async function folderLacks(dir: string, name: string): Promise<boolean> {
  try {
    return !(await readdir(dir)).some((entry) => foldName(entry) === foldName(name));
  } catch {
    return false;
  }
}
