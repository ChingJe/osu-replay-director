import { stat } from 'node:fs/promises';

/** Whether `dir` is an existing folder (false for a file, a missing path or any error). */
export async function isFolder(dir: string): Promise<boolean> {
  try {
    return (await stat(dir)).isDirectory();
  } catch {
    return false;
  }
}
