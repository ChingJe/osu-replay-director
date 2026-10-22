import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

/** The files below `dir` (relative, `/`-separated, sorted), leaving out those `ignore` names. */
async function filesBelow(
  dir: string,
  ignore: (relativePath: string) => boolean,
): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'),
    )
    .filter((file) => !ignore(file))
    .sort();
}

/**
 * Whether two folders hold the same files with the same contents, apart from the files
 * `ignore` names (the library's own, say). Folders without files do not count.
 */
export async function sameFiles(
  left: string,
  right: string,
  ignore: (relativePath: string) => boolean = () => false,
): Promise<boolean> {
  const [leftFiles, rightFiles] = await Promise.all([
    filesBelow(left, ignore),
    filesBelow(right, ignore),
  ]);
  if (leftFiles.length !== rightFiles.length) return false;
  if (leftFiles.some((file, index) => file !== rightFiles[index])) return false;
  // Sizes first: a changed set usually differs in some file's size, which is cheap to see.
  for (const file of leftFiles) {
    const [a, b] = await Promise.all([stat(path.join(left, file)), stat(path.join(right, file))]);
    if (a.size !== b.size) return false;
  }
  for (const file of leftFiles) {
    const [a, b] = await Promise.all([
      readFile(path.join(left, file)),
      readFile(path.join(right, file)),
    ]);
    if (!a.equals(b)) return false;
  }
  return true;
}
