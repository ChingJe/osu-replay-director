import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileIndexKey } from '@ord/core';
import type { FileIndex } from '@ord/core';

/**
 * Looks a name up case-insensitively and returns the actual relative path, or
 * null when the folder has no such file.
 */
export function resolveInIndex(files: FileIndex, name: string): string | null {
  return files[fileIndexKey(name)] ?? null;
}

/**
 * Indexes every regular file below `dir` (symbolic links are left out):
 * {@link fileIndexKey} of the relative path -> actual relative path.
 * Files whose relative path (with `/`) `exclude` accepts are left out.
 */
export async function buildFileIndex(
  dir: string,
  exclude: (relativePath: string) => boolean = () => false,
): Promise<FileIndex> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  const relativePaths = entries
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'),
    )
    .sort();

  // No prototype: file names such as "__proto__" or "constructor" are ordinary keys.
  const files: FileIndex = Object.create(null) as FileIndex;
  for (const relativePath of relativePaths) {
    if (exclude(relativePath)) continue;
    const key = fileIndexKey(relativePath);
    // When names fold to the same key, the first one in sort order wins.
    if (files[key] === undefined) files[key] = relativePath;
  }
  return files;
}
