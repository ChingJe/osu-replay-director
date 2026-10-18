import { readdir } from 'node:fs/promises';
import path from 'node:path';
import type { FileIndex } from '@ord/core';

/**
 * Normalises a file reference to the key format of a {@link FileIndex}:
 * `/` separators, no leading `./`, lower case. Beatmaps and skins are mostly
 * made on Windows, whose file names are case-insensitive, so references often
 * differ from the real names in case or use backslashes.
 */
export function fileIndexKey(name: string): string {
  return name
    .replaceAll('\\', '/')
    .replace(/^(?:\.\/+)+/, '')
    .toLowerCase();
}

/**
 * Looks a name up case-insensitively and returns the actual relative path, or
 * null when the folder has no such file.
 */
export function resolveInIndex(files: FileIndex, name: string): string | null {
  return files[fileIndexKey(name)] ?? null;
}

/**
 * Indexes every regular file below `dir` (symbolic links are left out):
 * lower-cased `/`-separated relative path -> actual relative path.
 * `excludeKeys` are index keys to leave out.
 */
export async function buildFileIndex(
  dir: string,
  excludeKeys: readonly string[] = [],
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
    const key = relativePath.toLowerCase();
    if (excludeKeys.includes(key)) continue;
    // When names differ only by case, the first one in sort order wins.
    if (files[key] === undefined) files[key] = relativePath;
  }
  return files;
}
