import { readdir } from 'node:fs/promises';

async function namesIn(folder: string): Promise<readonly string[] | null> {
  try {
    return await readdir(folder);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? [] : null;
  }
}

/**
 * Whether the application has never run here: none of its `files` in `settingsDir`, nor a copy
 * named after one, and nothing in `libraryDir`. A folder that cannot be read counts as used.
 */
export async function isFirstStart(where: {
  settingsDir: string;
  files: readonly string[];
  libraryDir: string;
}): Promise<boolean> {
  const kept = await namesIn(where.libraryDir);
  const names = await namesIn(where.settingsDir);
  if (kept === null || names === null || kept.length > 0) return false;
  return !names.some((name) => where.files.some((file) => name.startsWith(file)));
}
